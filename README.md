# rex-browser

**Your coding agent is stuck at a login. Sign in from your iPad, and it carries on in the same Chrome.**

rex-browser runs Chrome on your Mac and shows it on your iPad, inside the [Rex](https://www.superlogical.com/rex) app. You
tap, scroll and type there, and it happens in the Chrome on the Mac. The login stays on the Mac, where your agent needs it.

![A command in Rex opens a sign-in page from the Mac's Chrome on the iPad. It is signed in to, then a Wikipedia article is opened and scrolled.](docs/demo.gif)

*A real iPad, in real time, filmed at about 9 pictures a second. The taps are scripted and the sign-in page is a test page.*

It is a prototype: one person has used it, on one Mac and one iPad.

## Set up

You need macOS, Google Chrome, Node 22 or newer, and Rex on the Mac and the iPad. There is nothing else to install:

```sh
git clone https://github.com/hung-eggie-do-covergo/rex-browser
cd rex-browser
```

In Rex on the iPad, turn on Remote Control in the settings. That lets the Mac open a page there.

## Use

With Rex open on the iPad, run this on the Mac:

```sh
./rex-browser-web --client iPad https://github.com/login
```

`iPad` is the device's name in `rex client ls`. The page opens on the iPad by itself.

- **Tap, drag and flick** as on any page. Tapping a text field brings up the keyboard; the **Keyboard** button does too.
- **Go somewhere else** by tapping the site's name.
- **Popups and new tabs** are shown while they are open. **Back** closes a new tab.
- **Automatic, Sharp or Smooth** sets the picture while the page moves. Automatic is as sharp as your connection allows,
  Sharp never gets lighter, and Smooth starts light for the highest frame rate. The device remembers it.
- **The numbers** at the top right are the usual time from your touch to the next picture, the frames per second of the last
  movement, and the size of the last picture.

Ctrl+C on the Mac stops it and closes Chrome. Logins that a site keeps are still there next time.

### For the agent

While it runs, the agent can drive the same Chrome over the
[DevTools protocol](https://chromedevtools.github.io/devtools-protocol/), for example with Playwright's `connectOverCDP`. The
port is the first line of this file:

```sh
head -1 ~/Library/Application\ Support/rex-browser/profile/DevToolsActivePort
```

The agent can't call you to the iPad or hear when you are done yet. For now, you tell it.

### Bitwarden and passkeys

If Bitwarden is installed in the default profile of your everyday Chrome, rex-browser copies the extension, never its data.
Tap **Bitwarden** and log in once. It then suggests logins and offers its passkeys. It locks again whenever Chrome closes.

I tested passkeys in the terminal version below, but not yet on the iPad page.

### In the terminal

The first version draws the page in the terminal itself. It works in Rex without Remote Control, but it is slower:

```sh
./rex-browser https://example.com
```

Ctrl+L goes to an address, Ctrl+R reloads and Ctrl+Q quits. It needs a terminal with Kitty graphics, and is only tested in Rex.

## How it works

1. Chrome on the Mac opens the site, in its own profile. It sends a picture whenever the page changes.
2. A small Node program passes the pictures to a web page, over a WebSocket on `localhost`.
3. Rex forwards that `localhost` port to the iPad and opens the page in its built-in browser.
4. The page draws the pictures, and sends your taps and keys back to Chrome.

While the page moves, the pictures get lighter until your device keeps up, and a sharp one follows when it rests. Pictures
are skipped rather than piling up. There are no dependencies.

## Safety

- **It never opens your everyday Chrome profile.** It uses its own, in `~/Library/Application Support/rex-browser`.
- **It listens on loopback only.** The iPad reaches it through Rex.
- **The link holds a secret** that changes every run. Whoever has the link and can reach the port controls that Chrome, so don't share it.
- **Any program on the Mac can use the DevTools port** while it runs. That is how the agent gets in, and it means the agent can
  reach whatever you are signed in to there, including your whole Bitwarden vault while it is unlocked.
- **It doesn't log or save** what you type or the pictures, and Chrome's own password saving is off.

## What doesn't work

- Dropdown menus (`<select>`) don't show their list.
- Passkeys from iCloud, the Mac, a security key or a phone's QR code. Only Bitwarden's work.
- Downloads, file uploads, other extensions and HTTP password prompts.
- `--client` can fail for about a minute after Rex restarts on the iPad, while the old connection is still listed.
- Chrome is a normal app on the Mac, hidden as with Cmd+H, and shows for a moment when a window opens.
- One copy at a time per profile.

## Develop

```sh
npm test               # unit tests
node test/try.mjs      # the terminal version, on a local test page
```

## Others like it

[terminal-browser](https://github.com/zenbu-labs/terminal-browser), [casty](https://github.com/sanohiro/casty),
[awrit](https://github.com/chase/awrit) and [herdr-browser](https://github.com/ogulcancelik/herdr-browser) also show a browser
in a terminal. Look there first if that is what you want.

## License

[Apache-2.0](LICENSE). Not affiliated with Superlogical, Google or Bitwarden. The demo shows Wikipedia's
[iPad](https://en.wikipedia.org/wiki/IPad) article, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
