import Carbon.HIToolbox

/// 어느 앱 위에서든 먹는 단축키. 누른 동안 듣고, 떼면 보낸다. 기본은 ⌃⌥Space.
final class Hotkey {
    static var onDown: (() -> Void)?
    static var onUp: (() -> Void)?
    private var ref: EventHotKeyRef?

    @discardableResult
    func register() -> Bool {
        var specs = [
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
            EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
        ]
        InstallEventHandler(
            GetApplicationEventTarget(),
            { _, event, _ in
                if GetEventKind(event) == UInt32(kEventHotKeyPressed) {
                    Hotkey.onDown?()
                } else {
                    Hotkey.onUp?()
                }
                return noErr
            },
            2, &specs, nil, nil
        )
        let id = EventHotKeyID(signature: OSType(0x564F_5331), id: 1)
        let status = RegisterEventHotKey(
            UInt32(kVK_Space), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &ref
        )
        return status == noErr
    }
}
