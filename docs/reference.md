# rex-browser reference

Every command, option and file. [The guide](guide.md) explains how they work together.

[rex-browser-do](#rex-browser-do) · [rex-browser-web](#rex-browser-web) · [rex-browser](#rex-browser) · [Environment](#environment) ·
[Files](#files) · [Exit codes](#exit-codes)

## rex-browser-do

For agents. `open`, `show` and `check` start the browser if it isn't running.

### Pages and tabs

| Command | |
| --- | --- |
| `open URL [--new]` | Opens a page in the agent's tab, or in one more tab with `--new`. |
| `back`, `reload` | As in any browser. |
| `tabs` | Lists the agent's tabs, with a `*` at the one it works in. |
| `tab NUMBER` | Goes to that tab. |
| `close` | Closes the agent's tabs. Without `--as`, those of every agent in this terminal. Also works while a person is asked, which then counts as Can't do it. |

### Reading

| Command | |
| --- | --- |
| `look [TEXT]` | The page as text, with a `[number]` for each thing that can be used. An open dialog comes first. With TEXT, only the lines that have it. Cut at 16,000 characters. |
| `value NUMBER` | All of what is in a field, line breaks included. `look` shows its first 100 characters. A name works too, as with `click`. Never a password. |
| `shot [NUMBER]` | Saves a picture of what is on the screen, or of only that thing, and prints its path, size and cost in tokens. At most 800 pixels. If nothing changed since the last one, it says so. |
| `shot --large` | Up to 1568 pixels. |
| `shot --page` | The whole page, up to 10,000 pixels down. |
| `shot --width N` | The page as in a window N pixels wide, such as 390 for a phone. Only the width is a phone's: it still has a mouse and says it is Chrome on a Mac. The tab changes for a moment, and then is as before. |
| `shot --dark` | The page as with dark mode on, if it has one. |
| `wait TEXT [--seconds N]` | Waits until TEXT is on the page or in its address, for 20 seconds unless you say otherwise. |
| `js CODE` | Runs it in the page and prints the result. |
| `pointed` | What the person points at: a thing with its number, or a picture of an area and what is inside. |

### Acting

| Command | |
| --- | --- |
| `click NUMBER [--accept]` | Clicks it. If the page then asks "are you sure?", the answer is no, or yes with `--accept`. |
| `click NAME [--accept]` | The same for the one thing with exactly that name, such as `click "Save draft"`. Finds it on the page as it is now. If several have the name, or none, it clicks nothing and lists what comes close, with numbers. |
| `click X Y` | Clicks a place in the last `shot`. |
| `drag X Y X2 Y2` | Drags from one place in the last `shot` to another. |
| `type NUMBER TEXT [--enter]` | Replaces what is in a field, or chooses in a list. `--enter` presses Enter after it. A name works too, in quotes, as with `click`. |
| `type TEXT [--enter]` | Types where the cursor is. Several words need quotes. |
| `upload NUMBER FILE...` | Gives the page files from this Mac. The number is of the button or field that asks for them. |
| `download NUMBER [--to FILE] [--seconds N]` | Clicks what gives a file, waits until all of it is there, and prints its path, size and type, never what is in it. No window opens. Only you can read the file. It never replaces one that is there. `--seconds` is how long it may take to begin, 20 by default. A name works too, as with `click`. |
| `key NAME` | Such as `Enter`, `Tab`, `Escape`, `ArrowDown` or `Shift+Tab`. |
| `scroll [up\|down] [PIXELS]` | Down by most of a screen, unless you say otherwise. |

Numbers come from the last `look`. After the page changes, look again, or use names.

### Recording

| Command | |
| --- | --- |
| `record start` | Films the agent's tab, for 5 minutes at most. |
| `record stop [--frames N]` | Ends it. Gives a video for people, the steps as text, and one picture of up to 6 moments, or N, at most 12. |
| `record stop --ask [--to FILE] [--on DEVICE]` | Ends it, and has a person look at it in rex-dailies, which has to be installed. Prints their notes as JSON, each with the step it is about. If it was cut off, run it again. |
| `record at SECONDS` | One moment of it, larger. |

### People

| Command | |
| --- | --- |
| `ask MESSAGE [--on DEVICE]` | Opens the tab on a person's device and waits until they tap Done. Fails if they tap Can't do it. |
| `ask MESSAGE --screen` | The same, and lets them open this Mac's whole screen, with this browser as a normal window on the agent's page. Works without a tab too. Needs Screen Sharing to be on. |
| `ask` | Waits for them again, after an `ask` that was cut off. |
| `show [URL] [--on DEVICE]` | Opens the browser on the device where the person uses this terminal, or on the one you name. On the agent's tab if it has one, or on a new tab with URL. |
| `say TEXT [--at THING]` | In a [presentation](guide.md#a-live-presentation): shows TEXT on a card to who watches the agent's tab, points at THING, and returns once it can be read or they tap Next. THING is a number or a name, as with `click`. At most 300 characters. If nobody watches for a minute, it fails, but while a recording runs it goes on without them. |
| `say TEXT --voice FILE [--part FROM-TO]` | The same, for as long as this sound lasts, or these seconds of it. A recording that runs has the sound at that moment. |
| `say` | Takes the words away. `close` does too, and two minutes without a command. |
| `voice --out FOLDER [--lang LANG]` | Keeps the person's voice while they present, as one take for each `say`, with rex-recorder. They turn the microphone on in a strip under the page, or under the script. Each `say` waits for their Next meanwhile. Waits until the presentation ends, and prints the takes as JSON. |
| `script` | Says whether Rex runs on another device than the one with the demo, so whether to ask the person about a script. |
| `script --on DEVICE LINE...` | Shows these lines on DEVICE, as a [script for who presents](guide.md#present-it-to-others). From then on the words of `say` show only there, unless the person turns on **Captions** in it, and `say` waits for their Next. Up to 100 lines, each in quotes. It ends with `say` without words, or `close`. |
| `quit` | Closes the browser for everyone. |

### Checks

| Command | |
| --- | --- |
| `check URL TEXT [--seconds N]` | Passes if TEXT is on that page within 10 seconds, or N. It uses a tab of its own and closes it. |

### Options

| Option | |
| --- | --- |
| `--as NAME` | Be another agent, with tabs of its own. For subagents that share a terminal. |
| `--on DEVICE` | A part of the device's name in `rex client ls`. |
| `--at THING` | What `say` points at: a number from `look`, or a name. |
| `--voice FILE`, `--part FROM-TO` | With `say`: the sound of its words, and which seconds of it. |
| `--out FOLDER`, `--lang LANG` | With `voice`: where the takes go, and the language that is spoken, such as `vi-VN`. |
| `--to FILE` | Where `shot`, `record stop` or `download` saves. Otherwise it is deleted when the browser closes. |
| `--review TEXT` | With `shot` or `record stop`: also puts it in the tldp pane, for a person to look at. |
| `--profile DIR` | Use the Chrome profile in DIR. |
| `--help` | The short version of this page. |

## rex-browser-web

For people: starts the browser and prints the link to its page. If the browser is running already, it opens that on your device instead.

```sh
rex-browser-web [--client DEVICE] [--devtools] [--profile DIR] [URL]
```

| Option | |
| --- | --- |
| `--client DEVICE` | Opens the page on that device. |
| `--devtools` | Turns on Chrome's DevTools port, for Playwright and the like. Then any program on the Mac can control everything in that Chrome, including an unlocked password manager. Chrome writes the port to `DevToolsActivePort` in the profile. |
| `--profile DIR` | Use the Chrome profile in DIR. |

Ctrl+C stops it and closes Chrome.

## rex-browser

The first version, which draws the page in the terminal itself. It works in Rex without Remote Control, but it is slower, and agents can't
use it. It needs a terminal with Kitty graphics, and is only tested in Rex. Its DevTools port is always on.

```sh
rex-browser [--stats] [--profile DIR] [URL]
```

| Key | |
| --- | --- |
| Ctrl+L | Go to an address |
| Ctrl+R | Reload |
| Ctrl+Q | Quit |

`--stats` shows the size of each picture, the delay and the last tap in the address bar.

## Environment

| Variable | |
| --- | --- |
| `REX_BLOCK` | Set by Rex. Says which terminal an agent runs in. Without it there is no Talk, Point or alert. |
| `CLAUDE_CODE_SESSION_ID` | Tells agents apart outside Rex. Without either, the folder does. |
| `TLDP_HOME` | Where tldp keeps its panes. |
| `TLDP_PROOF` | Set by `tldp prove`: where `check` saves a picture of the page. |

## Files

| Path | |
| --- | --- |
| `~/Library/Application Support/rex-browser/profile` | The Chrome profile: logins, cookies and settings |
| `Added Extensions` in it | The extensions you added |
| `agents.sock` in it | How `rex-browser-do` reaches the browser |
| `recordings` in it | What a person was asked to look at with `record stop --ask`, for 30 days |
| `~/Library/Application Support/rex-waiting` | What waits for a person, shared with rex-recorder and rex-dailies: a title, the agent's name and times |
| `rex-browser-…` in the system's temporary folder | Screenshots, recordings and downloads, until the browser closes |

It uses port 47392 on this Mac only, or a random one if that is taken.

## Exit codes

| Code | `rex-browser-do` |
| --- | --- |
| 0 | It worked. |
| 1 | It didn't, and the reason is printed. Also when a person couldn't do what was asked, or a `check` didn't pass. |
| 2 | The command was wrong. |
