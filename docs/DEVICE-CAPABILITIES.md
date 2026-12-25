# Cross-Device Hardware and OS Capability Framework

Z apps request capabilities through a permission-aware runtime broker. The broker checks device support and OS permissions when a feature is used. Grants are scoped, visible and revocable.

## Capability families
- Filesystem: app sandbox, user-selected files/folders and external drives.
- Network: HTTPS, WebSocket and local-network discovery where permitted.
- Camera, microphone, audio playback/recording and media library.
- Location: approximate/precise and foreground/background only where OS policy allows.
- Bluetooth LE/classic, USB host/accessory/serial and NFC where supported.
- Sensors: accelerometer, gyroscope, magnetometer, proximity, light, barometer and device-specific sensors.
- Notifications, clipboard, drag/drop and share sheet.
- Screen capture/recording only with required OS consent.
- Haptics, vibration, torch and biometric authentication through OS APIs. Never access raw biometric templates.
- Contacts/calendar only through explicit permission and documented platform APIs.
- Background tasks and foreground services subject to OS restrictions.
- Device metadata limited to documented, non-sensitive fields and user consent.

## Permission result
Each request declares capability, purpose, scope, foreground/background mode and data retention. Results include granted, denied, restricted, unavailable, unsupported or revoked. Apps must handle every outcome.

## Portability
Implement per platform: Windows, macOS, Linux, Android, iOS and web where permitted. A common Z API can map to different native implementations. Unsupported operations return documented errors, never fabricated results.

## Security boundaries
No bypassing OS sandbox, permission prompts, app review, user consent or privilege boundaries. No covert camera/microphone/location/screen access. No promise of unrestricted filesystem or background execution.

## Test matrix
Test real hardware, missing hardware, denied/revoked permission, restricted account, offline state, low-power mode, app lifecycle transitions, OS version differences and emulator limitations.