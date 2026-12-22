import Foundation
import StoreKit
import UIKit

/// StoreKit supplies prices and verified transactions. Only the server grants a Kova plan.
/// A transaction remains unfinished until its account-bound server reconciliation succeeds.
@MainActor
final class KovaStoreKit {
    var onTransaction: (([String: String]) -> Void)?

    private var products: [String: Product] = [:]
    private var productIDs = Set<String>()
    private var accountToken: UUID?
    private var pending: [String: Transaction] = [:]
    private var generation = UUID()
    private var operation: UUID?
    private var updates: Task<Void, Never>?

    init() {
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                if Task.isCancelled { return }
                guard case .verified(let transaction) = result else { continue }
                self?.receive(transaction)
            }
        }
    }

    deinit { updates?.cancel() }

    func reset() {
        generation = UUID()
        operation = nil
        accountToken = nil
        products.removeAll()
        productIDs.removeAll()
        pending.removeAll()
    }

    func handle(_ body: [String: Any]) async throws -> Any {
        guard let action = body["action"] as? String else { throw StoreError.invalid }
        if action == "acknowledge" {
            let token = try token(in: body)
            guard token == accountToken,
                  let id = body["transactionId"] as? String,
                  let transaction = pending[id],
                  transaction.appAccountToken == token else { throw StoreError.accountChanged }
            let epoch = generation
            await transaction.finish()
            guard epoch == generation, token == accountToken else { throw StoreError.accountChanged }
            pending.removeValue(forKey: id)
            return ["ok": true]
        }
        guard operation == nil else { throw StoreError.busy }
        let operationID = UUID()
        operation = operationID
        let epoch = generation
        defer { if operation == operationID { operation = nil } }

        switch action {
        case "manage":
            let token = try token(in: body)
            guard token == accountToken,
                  let scene = UIApplication.shared.connectedScenes.first(where: {
                      $0.activationState == .foregroundActive && $0 is UIWindowScene
                  }) as? UIWindowScene else { throw StoreError.accountChanged }
            try await AppStore.showManageSubscriptions(in: scene)
            try check(epoch, token: token)
            return ["ok": true]

        case "products":
            let ids = try identifiers(in: body)
            let loaded = try await Product.products(for: ids)
            try check(epoch)
            guard loaded.count == ids.count,
                  loaded.allSatisfy({ $0.type == .autoRenewable && $0.subscription != nil }),
                  Set(loaded.compactMap { $0.subscription?.subscriptionGroupID }).count == 1 else {
                throw StoreError.unavailable
            }
            products = Dictionary(uniqueKeysWithValues: loaded.map { ($0.id, $0) })
            productIDs = ids
            return ["products": loaded.sorted { $0.id < $1.id }.map { product -> [String: Any] in
                let period = product.subscription!.subscriptionPeriod
                let unit: String
                switch period.unit {
                case .day: unit = "day"
                case .week: unit = "week"
                case .month: unit = "month"
                case .year: unit = "year"
                @unknown default: unit = "period"
                }
                return ["id": product.id, "name": product.displayName,
                        "description": product.description, "displayPrice": product.displayPrice,
                        "periodUnit": unit, "periodValue": period.value]
            }]

        case "current", "restore":
            let token = try token(in: body)
            let ids = try identifiers(in: body)
            if let active = accountToken, active != token { throw StoreError.accountChanged }
            accountToken = token
            productIDs = ids
            if action == "restore" { try await AppStore.sync() }
            try check(epoch, token: token)
            var collected: [String: [String: String]] = [:]
            for await result in Transaction.currentEntitlements {
                try check(epoch, token: token)
                guard case .verified(let transaction) = result else { throw StoreError.unverified }
                if let value = retain(transaction) { collected[value["transactionId"]!] = value }
            }
            for await result in Transaction.unfinished {
                try check(epoch, token: token)
                guard case .verified(let transaction) = result else { throw StoreError.unverified }
                if let value = retain(transaction) { collected[value["transactionId"]!] = value }
            }
            return ["transactions": Array(collected.values)]

        case "purchase":
            let token = try token(in: body)
            guard token == accountToken,
                  let id = body["productId"] as? String,
                  let product = products[id], productIDs.contains(id) else { throw StoreError.invalid }
            let result = try await product.purchase(options: [.appAccountToken(token)])
            try check(epoch, token: token)
            switch result {
            case .userCancelled: return ["status": "cancelled"]
            case .pending: return ["status": "pending"]
            case .success(let verification):
                guard case .verified(let transaction) = verification,
                      transaction.productID == id,
                      let value = retain(transaction) else { throw StoreError.unverified }
                return value.merging(["status": "purchased"]) { _, newer in newer }
            @unknown default: throw StoreError.unavailable
            }

        default: throw StoreError.invalid
        }
    }

    private func check(_ epoch: UUID, token: UUID? = nil) throws {
        guard epoch == generation, token == nil || token == accountToken else {
            throw StoreError.accountChanged
        }
        try Task.checkCancellation()
    }

    private func identifiers(in body: [String: Any]) throws -> Set<String> {
        guard let ids = body["productIds"] as? [String],
              !ids.isEmpty, ids.count <= 4, Set(ids).count == ids.count,
              ids.allSatisfy({ $0.range(of: "^[A-Za-z0-9._-]{1,200}$", options: .regularExpression) != nil }) else {
            throw StoreError.invalid
        }
        return Set(ids)
    }

    private func token(in body: [String: Any]) throws -> UUID {
        guard let text = body["accountToken"] as? String, let token = UUID(uuidString: text) else {
            throw StoreError.invalid
        }
        return token
    }

    private func retain(_ transaction: Transaction) -> [String: String]? {
        guard let token = accountToken, transaction.appAccountToken == token,
              transaction.productType == .autoRenewable, productIDs.contains(transaction.productID) else {
            return nil
        }
        let id = String(transaction.id)
        guard pending[id] != nil || pending.count < 64 else { return nil }
        pending[id] = transaction
        return ["transactionId": id, "productId": transaction.productID,
                "accountToken": token.uuidString.lowercased()]
    }

    private func receive(_ transaction: Transaction) {
        guard let value = retain(transaction) else { return }
        onTransaction?(value)
    }

    private enum StoreError: String, LocalizedError {
        case invalid = "Invalid subscription request."
        case busy = "Another subscription action is still running."
        case accountChanged = "Your account changed. Open Subscriptions again."
        case unavailable = "App Store subscriptions are unavailable. Please try again."
        case unverified = "The App Store purchase could not be verified. Try Restore purchases."
        var errorDescription: String? { rawValue }
    }
}
