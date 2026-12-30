// Read-only probe for disposable, uniquely titled GitHub runner windows.
// Match AX and CG bounds as the desktop adapter does even when CG redacts titles.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

static id readAttribute(id node, CFStringRef key) {
    CFTypeRef value = NULL;
    if (AXUIElementCopyAttributeValue((__bridge AXUIElementRef)node, key, &value)
          != kAXErrorSuccess) return nil;
    return CFBridgingRelease(value);
}

static BOOL ready(id window) {
    NSMutableArray *nodes = [NSMutableArray arrayWithObject:window];
    for (NSUInteger i = 0; i < nodes.count && nodes.count < 4000; i++) {
        id node = nodes[i];
        if ([readAttribute(node, kAXRoleAttribute) isEqual:@"AXButton"] &&
            ([readAttribute(node, kAXTitleAttribute) isEqual:@"Kova preview"] ||
             [readAttribute(node, kAXDescriptionAttribute) isEqual:@"Kova preview"] ||
             [readAttribute(node, CFSTR("AXLabel")) isEqual:@"Kova preview"])) return YES;
        NSArray *children = readAttribute(node, kAXChildrenAttribute);
        if (children) [nodes addObjectsFromArray:children];
    }
    return NO;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3 || !AXIsProcessTrusted()) {
            fprintf(stderr, "Runner requires Accessibility permission\n");
            return 1;
        }
        NSString *needle = @(argv[1]);
        pid_t expected = [@(argv[2]) intValue];
        NSString *appID = expected ? @"com.google.Chrome" : @"com.apple.TextEdit";
        NSDictionary *found = nil;
        for (NSRunningApplication *app in
                [NSRunningApplication runningApplicationsWithBundleIdentifier:appID]) {
            pid_t pid = app.processIdentifier;
            if (expected && expected != pid) continue;
            id ax = CFBridgingRelease(AXUIElementCreateApplication(pid));
            for (id window in readAttribute(ax, kAXWindowsAttribute)) {
                NSString *title = readAttribute(window, kAXTitleAttribute);
                if (![title containsString:needle]) continue;
                CGRect bounds = CGRectZero;
                id origin = readAttribute(window, kAXPositionAttribute);
                id size = readAttribute(window, kAXSizeAttribute);
                if (!origin || !size ||
                    !AXValueGetValue((__bridge AXValueRef)origin, kAXValueCGPointType, &bounds.origin) ||
                    !AXValueGetValue((__bridge AXValueRef)size, kAXValueCGSizeType, &bounds.size)) continue;
                NSArray *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(
                    kCGWindowListOptionOnScreenOnly, kCGNullWindowID));
                for (NSDictionary *row in windows) {
                    if ([row[@"kCGWindowOwnerPID"] intValue] != pid ||
                        [row[@"kCGWindowLayer"] intValue] != 0) continue;
                    CGRect actual;
                    if (!CGRectMakeWithDictionaryRepresentation(
                        (__bridge CFDictionaryRef)row[@"kCGWindowBounds"], &actual) ||
                        !CGRectEqualToRect(bounds, actual)) continue;
                    if (expected && !ready(window)) continue;
                    if (found) return 2;
                    found = @{@"handle":row[@"kCGWindowNumber"], @"name":title, @"pid":@(pid)};
                }
            }
        }
        if (found) {
            NSData *json = [NSJSONSerialization dataWithJSONObject:found options:0 error:NULL];
            fwrite(json.bytes, 1, json.length, stdout);
        }
        return 0;
    }
}
