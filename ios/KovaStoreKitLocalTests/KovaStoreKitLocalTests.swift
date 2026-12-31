import StoreKit
import StoreKitTest
import XCTest
@testable import KovaChat

final class KovaStoreKitLocalTests: XCTestCase {
    // These deliberately non-production products exist only in the test bundle.
    private let ids = ["com.kovagpt.localfixture.plus", "com.kovagpt.localfixture.pro"]

    @MainActor
    func testLocalCatalogPurchaseAndAccountBinding() async throws {
        XCTAssertTrue(KovaNativeBridgePolicy.personalDevice)
        XCTAssertFalse(KovaNativeBridgePolicy.accountHandlers(carPlay: false).contains("kovaStoreKit"))
        let fixture = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "KovaLocal", withExtension: "storekit"))
        let session = try SKTestSession(contentsOf: fixture)
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
        defer {
            session.clearTransactions()
            session.resetToDefaultState()
        }

        // Fail with the precise catalog mismatch, before attempting any purchase.
        // SKTestSession may log a configuration failure without throwing it.
        let localProducts = try await Product.products(for: ids)
        let loadedIDs = Set(localProducts.map(\.id))
        guard loadedIDs == Set(ids) else {
            XCTFail("Local StoreKit configuration did not load: expected \(ids.sorted()), got \(loadedIDs.sorted())")
            return
        }
        XCTAssertTrue(localProducts.allSatisfy { $0.type == .autoRenewable && $0.subscription != nil })
        XCTAssertEqual(Set(localProducts.compactMap { $0.subscription?.subscriptionGroupID }).count, 1)

        let store = KovaStoreKit()
        let owner = UUID().uuidString.lowercased()
        let other = UUID().uuidString.lowercased()
        let catalogResult = try await store.handle(["action": "products", "productIds": ids])
        let catalog = try XCTUnwrap(catalogResult as? [String: Any])
        let products = try XCTUnwrap(catalog["products"] as? [[String: Any]])
        XCTAssertEqual(Set(products.compactMap { $0["id"] as? String }), Set(ids))
        XCTAssertEqual(products.count, 2)
        for product in products {
            XCTAssertFalse((product["displayPrice"] as? String ?? "").isEmpty)
            XCTAssertEqual(product["periodUnit"] as? String, "month")
        }

        let initialResult = try await store.handle(["action": "current", "accountToken": owner, "productIds": ids])
        let initial = try XCTUnwrap(initialResult as? [String: Any])
        XCTAssertEqual((initial["transactions"] as? [[String: String]])?.count, 0)

        let purchaseResult = try await store.handle(["action": "purchase", "accountToken": owner, "productId": ids[0]])
        let purchase = try XCTUnwrap(purchaseResult as? [String: String])
        XCTAssertEqual(purchase["status"], "purchased")
        XCTAssertEqual(purchase["accountToken"], owner)
        let transactionID = try XCTUnwrap(purchase["transactionId"])

        // Positive proof that StoreKit is running against the local Xcode environment.
        var observedLocal = false
        for await result in Transaction.unfinished {
            if case .verified(let transaction) = result, String(transaction.id) == transactionID {
                XCTAssertEqual(transaction.environment, .xcode)
                XCTAssertEqual(transaction.appAccountToken?.uuidString.lowercased(), owner)
                observedLocal = true
            }
        }
        XCTAssertTrue(observedLocal, "Purchase must remain unfinished until acknowledgement")

        do {
            _ = try await store.handle(["action": "acknowledge", "accountToken": other, "transactionId": transactionID])
            XCTFail("Another Kova account cannot acknowledge the purchase")
        } catch {
            // The production coordinator rejects a mismatched account token.
        }
        let ackResult = try await store.handle(["action": "acknowledge", "accountToken": owner, "transactionId": transactionID])
        let ack = try XCTUnwrap(ackResult as? [String: Bool])
        XCTAssertEqual(ack["ok"], true)

        store.reset()
        let switchedResult = try await store.handle(["action": "current", "accountToken": other, "productIds": ids])
        let switched = try XCTUnwrap(switchedResult as? [String: Any])
        XCTAssertEqual((switched["transactions"] as? [[String: String]])?.count, 0)
        store.reset()
        let returnedResult = try await store.handle(["action": "current", "accountToken": owner, "productIds": ids])
        let returned = try XCTUnwrap(returnedResult as? [String: Any])
        XCTAssertTrue((returned["transactions"] as? [[String: String]])?.contains(where: {
            $0["transactionId"] == transactionID
        }) == true)
    }
}
