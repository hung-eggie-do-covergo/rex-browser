# How rex-browser works

[In short](#in-short) · [The picture](#the-picture) · [Agents](#agents) · [Sharing a tab](#sharing-a-tab) · [What Rex does](#what-rex-does) ·
[Other tools](#other-tools) · [Extensions](#extensions) · [Closing](#closing) · [Security](#security) · [The built file](#the-built-file) · [The code](#the-code)

## In short

```
 agent ── rex-browser-do ──┐
                           ├── rex-browser-web ── Chrome
 you ── page ── Rex ───────┘
```

1. Chrome on the Mac opens the site, in a profile of its own. It sends a picture whenever the page changes.
2. A small Node program passes the pictures to a web page, over a WebSocket on `localhost`.
3. Rex forwards that port to your device and opens the page in its built-in browser.
4. The page draws the pictures, and sends your taps and keys back to Chrome.

There are no dependencies: only Node, Chrome, and ffmpeg for recordings.

## The picture

Chrome's screencast gives a JPEG for each change, and nothing while the page rests. The page confirms each one it has drawn. At most two
are on the way at a time, so a slow connection skips pictures and never falls behind.

While the page moves, the pictures get smaller and lighter until your device keeps up. Once it rests, a sharp one follows.

Real video would be smoother and use less data. The screencast needs nothing installed and no permission to record the screen, so it came first.

Chrome runs as a normal app, hidden as with Cmd+H, and not headless: Bitwarden hangs in a headless Chrome. Minimizing its window or moving it
off the screen crops the picture.

## Agents

`rex-browser-do` sends one command over a Unix socket in the profile folder and prints the answer. If nothing answers, `open`, `show` and
`check` start the browser.

An agent is told apart by its Rex terminal, else its Claude Code session, else its folder, plus the name from `--as`. Each has its own tabs, and
a popup of its tab is also its own.

`look` runs in the page, in a world of its own that the site's scripts can't see or change. It walks what is visible, inside open shadow roots
and same-site frames too, and numbers what can be used. Text is far cheaper for a model than a picture, and a number is harder to miss than a
place on the screen. Before a click, it checks that nothing covers the target.

## Sharing a tab

You and the agent use the same Chrome tab, so there is one keyboard focus. At first, touching the page took the tab from the agent. That
interrupted it all the time, so now only **Pause** and `ask` make it wait.

If you used the tab in the last few seconds, `type` fills the field in one go and gives you back the focus, instead of clicking and typing key by
key. The agent's next command says that you used the tab.

A presentation is the one time that Pause doesn't make the agent's command fail. The command waits for Resume, or a script would break off in front
of whoever watches. The words are drawn by the page on the device, like the agent's cursor, so a website can't see or change them.

A page can't tell whether the screen it is on is shared, so a script for who presents isn't hidden there but goes to another device. That page has a
key of its own, which only reads the script and does Next, Pause and Captions.

## What Rex does

rex-browser only uses Rex's own command line:

- `client.url.open` opens the page on your device, and Rex forwards the port.
- `ask` marks the terminal as waiting, with the same message that programs send Rex to report their status.
- Talk reads the terminal with `rex capture` and types with `rex send`. It refuses if only a shell is running there, which would run your words as a command.
- `rex block inspect` tells whether an agent's terminal still exists.

Rex can only show a terminal in a pane for now, not a web page. So the page opens over Rex rather than beside the terminal.

## Other tools

rex-recorder and rex-dailies open pages on the same device. Each tool writes a small file for each of its requests in one shared folder and
reads those of the others. There is no server between them, so each also works alone. A file that isn't written again for a minute counts as gone.

Their pages are tabs, in frames that run on the device, because the microphone and sound are there. Rex brings only one port to the device, so
rex-browser passes these pages on under its own address.

## Extensions

Chrome asks before it adds an extension, in a window that would never show on your device. So the store's button calls rex-browser instead. It
downloads the extension from Google, checks its signature, and asks you on the page. An update that wants more permissions is not installed.

It runs from that download at first. From the next start Chrome has its own copy from the store, asked for with a file in the profile's
`External Extensions`, and rex-browser switches it on. A copy that only rex-browser loads would be missing when nothing controls Chrome. If the
store can't be reached, the download is used again.

## Closing

A browser that an agent started has nobody to close it, so it looks once a minute:

- An agent whose terminal is gone twice in a row loses its tabs, unless you are looking at one. Twice, because Rex may be bringing its terminals back.
- With only empty pages left, it quits after five minutes. Otherwise after two hours without use.

When it quits, it closes the port forward that Rex made for it. It uses the same port each time, so a crash can't leave a growing list of them.

## Security

What it protects against is a mistake, a curious website, and another device on the network. It doesn't protect against a program that runs as
you on the Mac.

- **The port** is on loopback only. A request needs the 24-byte secret in the link, a `localhost` host name, and for the WebSocket the page's
  own origin. So a website open in another browser can't connect.
- **Agents** use a socket in the profile folder, which only your user can open. They can't open an extension's pages, and `look` says only whether a
  password field is filled. `js` can read anything on the page.
- **Text from a website** is marked as such when an agent reads it, so that it isn't taken for an instruction. That helps, but can't be relied on.
- **Talk** types only to an agent that has a tab here. The name of what you point at comes from the website, so it isn't typed into the terminal:
  the agent asks for it with `pointed`.
- **The whole screen** opens only when a person taps for it: from the menu, or when an agent asks with `--screen`. It opens from the page that already has it open, and needs the Mac's own name and
  password. rex-browser passes the bytes on without keeping them. Agents get no command for it. If the agent has a page open, Chrome restarts without the
  pipe on the same profile, so for that time nothing controls it. **Done** restarts it with the pipe.
- **Pages of the other tools** share an address with the page that controls the browser. So only the scripts they were made with may run in them,
  and only the few addresses they need are passed on.
- **Downloads** are off, except while an agent's `download` runs. What another tab starts meanwhile is stopped. The file is saved for your user only,
  and never replaces one.
- **DevTools** goes over a pipe that only rex-browser holds. `--devtools` opens a port as well, and the terminal version always does.
- **Bot checks** can tell that a program controls this Chrome. rex-browser doesn't disguise it.

## The built file

`npm run build` puts Node and all the code in one file with Node's single executable support, which needs Node 26. The three commands are
one file, which picks what to run by the name it is started with. It is signed, but not notarized by Apple, so macOS asks about a copy that was
downloaded with a browser.

GitHub builds it on every push, and opens a page with it as a check. A tag such as `v0.1.2` also publishes it as a release.

## The code

| File | |
| --- | --- |
| `rex-browser-do`, `rex-browser-web`, `rex-browser` | The three commands |
| `lib/web.mjs` | The server behind the page: tabs, pictures, taps |
| `lib/viewer.html` | The page on your device |
| `lib/prompter.html` | The script of a presentation, on a second device |
| `lib/agents.mjs` | What agents can do, asking and pausing |
| `lib/look.mjs` | What runs inside a website to read and point |
| `lib/chrome.mjs`, `lib/keys.mjs`, `lib/socket.mjs` | Starting Chrome, its key events, the WebSocket |
| `lib/mirror.mjs`, `lib/screen.html`, `lib/novnc.js` | The Mac's whole screen: a relay to its Screen Sharing, the page for it, and [noVNC](https://github.com/novnc/noVNC) in one file |
| `lib/queue.mjs`, `lib/tools.mjs` | Taking turns with rex-recorder and rex-dailies, and their pages as tabs |
| `lib/capture.mjs` | Recordings |
| `lib/extensions.mjs` | Adding, updating and removing extensions |
| `lib/rex.mjs`, `lib/tldp.mjs` | Rex and tldp |
| `lib/app.mjs`, `lib/bar.mjs`, `lib/input.mjs`, `lib/png.mjs`, `lib/screen.mjs` | The terminal version. `lib/bar.mjs` also reads addresses for the others. |

```sh
npm test               # unit tests, and whether the reference is complete
node test/try.mjs      # the terminal version, on a local test page
```
