# App Icons

Place your app icons here before building:

| File          | Size       | Used for                      |
|---------------|------------|-------------------------------|
| `icon.png`    | 512×512 px | Linux + system tray           |
| `icon.ico`    | 256×256 px | Windows installer & taskbar   |
| `icon.icns`   | 512×512 px | macOS dock & DMG              |

## Generating icons from a PNG

If you have a 1024×1024 source PNG, use these tools:

**Windows (.ico):**
```bash
npx png-to-ico icon.png > icon.ico
```

**macOS (.icns):**
```bash
iconutil -c icns icon.iconset   # requires macOS
```

**Or use electron-icon-builder:**
```bash
npx electron-icon-builder --input=icon.png --output=./
```

Until you add icons, the app will still run — the tray icon and packaged installer
will simply use OS defaults or skip the icon gracefully.
