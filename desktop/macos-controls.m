// Run exactly one action in the user-selected window. No global input events,
// AppleScript, synthetic keystrokes, or automatic OS permission changes.
#import <ApplicationServices/ApplicationServices.h>
#import <Foundation/Foundation.h>

static void fail(const char *reason) {
    fprintf(stderr, "%s\n", reason);
    exit(1);
}

static AXUIElementRef ax(id element) {
    return (__bridge AXUIElementRef)element;
}

static id attribute(id element, NSString *key) {
    CFTypeRef value = NULL;
    if (AXUIElementCopyAttributeValue(ax(element), (__bridge CFStringRef)key, &value)
        != kAXErrorSuccess) return nil;
    return CFBridgingRelease(value);
}

static CGRect bounds(id element) {
    id origin = attribute(element, @"AXPosition"), size = attribute(element, @"AXSize");
    CGRect rect = CGRectZero;
    if (!origin || !size ||
        !AXValueGetValue((__bridge AXValueRef)origin, kAXValueCGPointType, &rect.origin) ||
        !AXValueGetValue((__bridge AXValueRef)size, kAXValueCGSizeType, &rect.size))
        return CGRectZero;
    return rect;
}

static NSDictionary *windowInfo(CGWindowID windowID, NSString *title) {
    NSArray *rows = CFBridgingRelease(CGWindowListCopyWindowInfo(
        kCGWindowListOptionIncludingWindow, windowID));
    NSDictionary *row = rows.firstObject;
    if (rows.count != 1 || [row[@"kCGWindowNumber"] unsignedIntValue] != windowID ||
        ![row[@"kCGWindowIsOnscreen"] boolValue] ||
        (row[@"kCGWindowName"] && ![row[@"kCGWindowName"] isEqual:title]))
        fail("Window changed");
    return row;
}

static id selectedWindow(CGWindowID windowID, NSString *title, pid_t pid) {
    NSDictionary *row = windowInfo(windowID, title);
    if (pid <= 0 || [row[@"kCGWindowOwnerPID"] intValue] != pid) fail("Process changed");
    id app = CFBridgingRelease(AXUIElementCreateApplication(pid));
    id match = nil;
    for (id window in attribute(app, @"AXWindows")) {
        if (![attribute(window, @"AXTitle") isEqual:title]) continue;
        if (match) fail("Ambiguous window");
        match = window;
    }
    if (!match) fail("No matching accessibility window");
    // CoreGraphics can redact the title. Require the actual AX title and
    // geometry to match the selected window in its owning process.
    CGRect frame;
    if (!row[@"kCGWindowBounds"] || !CGRectMakeWithDictionaryRepresentation(
            (__bridge CFDictionaryRef)row[@"kCGWindowBounds"], &frame) ||
        !CGRectEqualToRect(frame, bounds(match))) fail("Window bounds changed");
    return match;
}

static BOOL supports(id element, NSString *action) {
    CFArrayRef names = NULL;
    if (AXUIElementCopyActionNames(ax(element), &names) != kAXErrorSuccess) return NO;
    NSArray *actions = CFBridgingRelease(names);
    return [actions containsObject:action];
}

static void perform(id element, NSString *action) {
    if (AXUIElementPerformAction(ax(element), (__bridge CFStringRef)action) != kAXErrorSuccess)
        fail("Accessibility action failed");
}

static NSArray *descendants(id root) {
    NSMutableArray *queue = [NSMutableArray arrayWithObject:root];
    for (NSUInteger index = 0; index < queue.count; index++) {
        NSArray *children = attribute(queue[index], @"AXChildren");
        if (queue.count + children.count > 4000) fail("Accessibility tree too large");
        if (children) [queue addObjectsFromArray:children];
    }
    return queue;
}

// Web views with overlay scrollbars can expose AXScrollToVisible on document
// content instead of a scrollbar. Use only a node inside the single web area.
static id webScrollTarget(id area, BOOL down) {
    CGRect view = bounds(area);
    if (CGRectIsEmpty(view)) fail("No visible area");
    CGFloat height = CGRectGetHeight(view);
    CGFloat edge = down ? CGRectGetMaxY(view) : CGRectGetMinY(view);
    CGFloat best = CGFLOAT_MAX;
    id target = nil;
    for (id item in descendants(area)) {
        if (![attribute(item, @"AXRole") isEqual:@"AXStaticText"]) continue;
        CGRect rect = bounds(item);
        // Chromium clips offscreen text to a one-pixel strip at the viewport edge.
        CGFloat offset = down ? CGRectGetMinY(rect) - edge : edge - CGRectGetMaxY(rect);
        if (offset < -2 || offset > height || offset >= best) continue;
        if (!supports(item, @"AXScrollToVisible")) continue;
        best = offset;
        target = item;
    }
    if (!target) fail("No accessible content in that direction");
    return target;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 5) fail("Invalid arguments");
        if (!AXIsProcessTrusted()) fail("Accessibility permission required");
        NSArray<NSString *> *args = NSProcessInfo.processInfo.arguments;
        CGWindowID windowID = (CGWindowID)args[1].longLongValue;
        NSString *title = args[2], *label = args[3], *kind = args[4];
        NSString *role = @{@"fill": @"AXTextField", @"toggle": @"AXCheckBox",
                           @"press": @"AXButton", @"scroll": @"AXScrollBar"}[kind];
        if (!windowID || !role || !title.length || !label.length) fail("Invalid target");
        pid_t pid = [windowInfo(windowID, title)[@"kCGWindowOwnerPID"] intValue];
        id window = selectedWindow(windowID, title, pid);
        BOOL scroll = [kind isEqual:@"scroll"], down = [label isEqual:@"down"];
        if (scroll && !down && ![label isEqual:@"up"]) fail("Invalid direction");
        NSString *action = scroll ? (down ? @"AXIncrement" : @"AXDecrement") : @"AXPress";
        NSMutableArray *pages = [NSMutableArray array];
        id match = nil;
        CGRect frame = bounds(window);
        for (id item in descendants(window)) {
            NSString *itemRole = attribute(item, @"AXRole");
            if (scroll && [itemRole isEqual:@"AXWebArea"]) [pages addObject:item];
            if (![itemRole isEqual:role] || ![attribute(item, @"AXEnabled") boolValue] ||
                !CGRectIntersectsRect(frame, bounds(item))) continue;
            if (scroll) {
                if (![attribute(item, @"AXOrientation") isEqual:@"AXVerticalOrientation"] ||
                    !supports(item, action)) continue;
            } else {
                if ([attribute(item, @"AXSubrole") isEqual:@"AXSecureTextField"]) continue;
                if (![attribute(item, @"AXTitle") isEqual:label] &&
                    ![attribute(item, @"AXDescription") isEqual:label] &&
                    ![attribute(item, @"AXLabel") isEqual:label]) continue;
            }
            if (match) fail("Ambiguous control");
            match = item;
        }
        if (!match && scroll && pages.count == 1) {
            match = webScrollTarget(pages.firstObject, down);
            action = @"AXScrollToVisible";
        }
        if (!match) fail("No matching control");
        if (!CFEqual(ax(window), ax(selectedWindow(windowID, title, pid))))
            fail("Window changed during selection");
        if ([kind isEqual:@"fill"]) {
            NSString *input = NSProcessInfo.processInfo.environment[@"KOVA_TEXT"];
            if (!input.length || AXUIElementSetAttributeValue(ax(match), kAXValueAttribute,
                    (__bridge CFStringRef)input) != kAXErrorSuccess) fail("Cannot set field");
            for (int attempt = 0; attempt < 30; attempt++) {
                if ([attribute(match, @"AXValue") isEqual:input]) return 0;
                [NSThread sleepForTimeInterval:0.05];
            }
            fail("Not applied");
        } else {
            perform(match, action);
        }
        return 0;
    }
}
