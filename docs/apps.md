# The apps

ViewLok is a website first: your server serves it at the address you give it, and every browser opens it. The apps
have the same screens, and add what a browser cannot do.

| | File | Updates |
|---|---|---|
| 🌐 Web, iPhone and iPad | none: the site | always up to date |
| 🤖 Android | `viewlok-x.y.z.apk` | says when a version is out and opens its download |
| 🪟 Windows | `viewlok-setup-x.y.z.exe` | updates itself |
| 🍎 macOS (Apple silicon and Intel) | `viewlok-mac-x.y.z.dmg` | says when a version is out and opens its download |
| 🐧 Linux, Steam Deck | `viewlok-x.y.z.AppImage` | updates itself |

They are on the [releases page](https://github.com/LokLakh-s/ViewLok/releases). Your members find them in the app too,
with the steps for their device: **Settings › PC app and phone**.

At its first launch, an app asks for the address of your ViewLok, such as `https://viewlok.example.com`. At home
without https, `http://192.168.1.10:8097` works in the apps too.

## 🌐 Web, iPhone and iPad

Nothing to install. On an iPhone or an iPad there is no app for now: in Safari, **Share › Add to Home Screen** puts
ViewLok's icon there, like an app.

A page left open loads a new version of the site by itself, at a quiet moment.

## 🤖 Android

1. Download the file on the phone, then open it.
2. Android asks to let your browser install apps: accept, go back, then **Install**.

What the Android app adds: **Download** on a film or an episode keeps it on the phone with its subtitles, to watch
without the network. Where you stopped goes back to your account once the network is back. Each download stays 30
days; for a series, "The next 3 episodes" arrive by themselves on Wi-Fi.

The app is `org.loklakh.viewlok`, signed with the key whose certificate has this SHA-256 fingerprint:

```text
28:E0:40:ED:2F:60:E0:D3:E7:13:CA:DD:10:30:7C:C2:0D:B6:80:27:28:CB:0B:61:8C:EF:FE:1C:D8:FF:0E:B7
```

An Android app is never offered a version newer than your server's: it updates when you update ViewLok.

## 🪟 Windows

Open the downloaded file: ViewLok installs and starts. If Windows says the app is not recognised: **More info**, then
**Run anyway** (the app is not signed with a paid certificate).

## 🍎 macOS

Open the downloaded file and drag ViewLok into Applications. On its first launch, macOS blocks it, as it is not signed
with an Apple developer account: **System Settings › Privacy & Security › Open Anyway**.

## 🐧 Linux

Make the file executable (right click › Properties › "Allow executing", or `chmod +x`), then start it: it is the
whole app, nothing else to install.

## 🎮 Steam Deck and the sofa

1. In Desktop Mode, download the AppImage and make it executable. Do not rename it: it updates itself under that
   name.
2. In Steam: **Games › Add a Non-Steam Game to My Library**, then pick the file.
3. Back in Game Mode, ViewLok opens full screen from your library, with the controller: A to choose, B to go back,
   ☰ for the home page.

On any computer, **Settings › Display › TV mode** gives the TV's layout and the controller, for a computer plugged into
a TV. **Settings › Controller** shows what each button does, and changes it.

## 📺 TVs

Your TV's Jellyfin app works with your Jellyfin as before. To sign it in without typing a password: on the TV, choose
**Quick Connect** in the Jellyfin app, then type the 6-digit code it shows in ViewLok, **Settings › Connect a TV**.
