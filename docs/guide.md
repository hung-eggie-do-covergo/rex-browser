# rex-browser guide

[The first sign-in](#the-first-sign-in) · [Use the page](#use-the-page) · [Share it with an agent](#share-it-with-an-agent) ·
[Talk and Point](#talk-and-point) · [A live presentation](#a-live-presentation) · [Alerts](#alerts) · [Pictures and recordings](#pictures-and-recordings) · [Extensions](#extensions) ·
[With tldp](#with-tldp) · [With rex-recorder and rex-dailies](#with-rex-recorder-and-rex-dailies) · [When it closes](#when-it-closes) · [The Mac's whole screen](#the-macs-whole-screen) · [Safety](#safety) · [What doesn't work](#what-doesnt-work) ·
[When something is wrong](#when-something-is-wrong)

[Install](install.md) comes first. [The reference](reference.md) lists every command, and [how it works](design.md) explains the design.

## The first sign-in

With the skill installed, ask your agent for something that needs a login, such as "change my GitHub bio". It runs commands like these:

```sh
rex-browser-do open https://github.com/settings/profile
rex-browser-do look                       # the page as text, with a [number] for each thing to use
rex-browser-do ask "Sign in to GitHub"    # opens on your device, and waits until you tap Done
rex-browser-do look
rex-browser-do type 2 "New bio"
rex-browser-do click 9
rex-browser-do close
```

At `ask`, the page opens on your device with a bar that says what the agent needs. Sign in, tap **Done**, and it carries on. If you
can't, tap **Can't do it**, and it is told so. If several agents ask, they take turns.

An agent that needs several sites can open them all and ask once. You then get a button for each site next to its message, and tap **Done** when
you have been through them.

The page opens where it is open already, else on the device you used last, else on the one that connected to Rex last. It shows on
one device at a time. `show` opens it on the device where you use the agent's terminal, when Rex can tell which one that is.

You can also open a page yourself. `iPad` is the device's name in `rex client ls`:

```sh
rex-browser-do show https://github.com/login --on iPad
```

## Use the page

- **Tap, drag and flick** as on any page. Tapping a text field brings up the keyboard.
- **Tap the site's name** to go somewhere else.
- **The number** is how many tabs there are. Tap it to see them, and which agent has which.
- **The ⋮ menu** has the rest:
  - Save a screenshot or a recording to your device.
  - Add an extension.
  - Hide the toolbar.
  - **Cursors** has six looks for your cursor and six for the agent's. Each device remembers its own. Where there is no cursor,
    such as on an iPad, yours shows where you tap.
  - **Picture while moving**: Sharp, unless you change it. Automatic gets lighter when your connection is slow, and Smooth starts light for
    the highest frame rate.

## Share it with an agent

- **Each agent has tabs of its own**, and can't use another's. Agents that share a terminal share tabs, unless each has a name: `--as NAME`.
- **You can tell when an agent has a tab**: a row at the top says so, and the page has a frame in Rex's colours.
- **You can use its tab while it works.** Nothing you do there stops it. It is told, so it looks again.
- **Pause** makes it wait until you tap **Resume**. Do that before you type a password it didn't ask you for, as you share one keyboard focus.

## Talk and Point

These need an agent that runs in a Rex terminal. When it isn't clear which terminal that is, they aren't there.

- **Talk** shows the agent's live terminal under the page. What you type there goes to the agent, and it keeps its tab.
- **Point**, in Talk, picks something on the page to say something about. The agent gets the exact button or field, with a number to use it by.
  Or drag a box over an area: the agent gets a picture of just that, and what is inside it.
- **Open its terminal in Rex** is the arrow at the top of Talk.

## A live presentation

An agent can show you how something works, on your device, while you watch. It says what it does with `say`:

```sh
rex-browser-do open https://shop.example/orders && rex-browser-do show &&
rex-browser-do say "This order was never paid, so I cancel it." --at "Cancel order" &&
rex-browser-do click "Cancel order" &&
rex-browser-do wait "Cancelled" &&
rex-browser-do say "The customer gets an email right away." &&
rex-browser-do say
```

- **The words** are on a card over the page, and the agent's cursor and a frame show what it uses next. The website itself isn't changed.
- **It goes on by itself** after the time it takes to say the words aloud. **Next** goes on at once.
- **Pause** holds it for as long as you like, also to try something yourself. **Resume** carries on from there.
- **When a step fails,** the card only says that something didn't go as planned. The agent gets the error, and can go on.
- **In a recording,** the words are in the list of steps, with their times. The card isn't in the video.

### Present it to others

When you share your screen and do the talking, have the script on a second device that runs Rex, such as an iPad next to your MacBook. The agent
finds out whether there is one, and asks you.

```sh
rex-browser-do script                       # which other devices run Rex
rex-browser-do script --on iPad "This order was never paid, so I cancel it." "The customer gets an email right away."
```

- **The script** shows the line to say now, and the next three. The words are no longer on the shared page. The cursor and the frame still are.
- **Keep the demo in front** on the shared screen. When it isn't, the script says so, and after a minute the demo stops.
- **You set the pace:** the agent goes on when you tap **Next** there, or press Space or → on its keyboard. **Pause** is there too.
- **Captions** at the top of the script shows the line you are at on the shared page too, or takes it away again. Off at first. The next lines
  never show there.
- **It can't control the browser** beyond those buttons.
- **Talk and the tabs on the shared page** can still show others what you may not want them to see, so leave those closed.

If another agent asks you for something meanwhile, its page comes to the front, as always. Go back with the tabs button within a minute, or the
presentation breaks off.

### Present by yourself

You don't have to wait for an agent to offer it. Whenever one works in the tab you see, press **Present** next to **Pause**:

- **It stops before each step.** The page points at what comes next, such as "Next: Click Approve", and waits for your **Next**.
- **You write the line for it,** or leave it empty. Change a line of the agent the same way.
- **The microphone** keeps your voice, also in a presentation that the agent started.
- **With a second device,** the button beside it moves your lines there. The page that others see then has only the demo, and captions if you turn them on.

When no step waits any more, the page says so and offers **Make the film** and **Just stop**. **Stop presenting** at the top does the same at any time. **Make the film** gives the agent your steps, lines and voice. With **Just stop** it goes on as before.

### A film with your voice

With [rex-recorder](https://github.com/hung-eggie-do-covergo/rex-recorder), you say the lines and the agent performs the demo to your voice. It needs rex-recorder 0.2.0, and rex-dailies 0.3.0 to watch it, or newer. One device is enough: recording, watching and fixing are tabs in
the same page, one after the other.

1. **You say each line,** in one of two ways. Nothing has to be timed.
   - **While you present.** A strip under the page keeps your voice. It records nothing until you tap it, and shows a light while it does. Each step waits for your **Next**. With a script on a second
     device, the strip is there, not on the page that others see.
   - **Before the film.** The agent asks for all lines at once.
2. **The agent films the demo again,** and each step takes as long as your line. The page says that it films, and is silent meanwhile. You don't have to be there.
3. **You watch the film** in rex-dailies, if you have it, and leave notes. It opens by itself if you stayed on the page. Say a line again right in a note, if you like.
4. **The agent changes that line or step and films it again.** The rest keeps your voice. It is the same when the app has changed later.

```sh
rex-browser-do record start
rex-browser-do say "This order was never paid, so I cancel it." --at "Cancel order" --voice takes/01.wav --part 1.42-4.1
rex-browser-do click "Cancel order"
rex-browser-do record stop --ask --to demo.mp4
```

A film stops at 5 minutes. You hear your voice in the film, not on the page while it is being made.

## Alerts

`ask` marks the agent's tab in Rex as waiting, with its message. On a Mac, Rex can turn that into a notification, a sound and a Dock
badge, as you set it in **Settings > Notifications**. On an iPad it only marks the tab for now.

## Pictures and recordings

```sh
rex-browser-do shot                       # small by default, about 530 tokens
rex-browser-do shot 7                     # only thing number 7, often under 100
rex-browser-do record start
rex-browser-do record stop --to demo.mp4  # a video for you, and one cheap picture of the steps for the agent
```

Each prints what it costs the agent to look at. The agent doesn't have to open the video: it gets the steps as text, and a few moments
in one picture.

A recording needs ffmpeg (`brew install ffmpeg`), stops after 5 minutes, and pauses while you have the tab. What an agent typed isn't in
the text, but it can be seen in the pictures, except passwords.

## Extensions

Nothing is built in. Tap **⋮**, then **Add an extension** to open the Chrome Web Store, and add one as usual. You see what it asks for on
your device before it is added. To remove it, hold its icon, or right-click it.

- Each one gets an icon in the bar, which opens its popup as a page. **Back** returns to the site.
- New versions are looked for once a day and used from the next start. One that asks for more is skipped: remove it and add it again.
- Extensions that act on the current tab from their popup may not work, because the popup is a tab of its own.

With Bitwarden, you can fill in passwords and use the passkeys it keeps. It locks again whenever Chrome closes. Its passkeys were tested in
the [terminal version](reference.md#rex-browser), but not yet on the iPad page.

## With tldp

If the agent has a [tldp](https://github.com/hung-eggie-do-covergo/tldp) status pane in its Rex terminal, the browser uses it. The page
shows the agent's steps, what it is on and what waits for you. That needs tldp 0.10 or newer. And from the command line:

```sh
rex-browser-do ask "Sign in to GitHub"                 # also shows in the pane as waiting on you, until you tap Done
rex-browser-do record stop --review "Is this right?"   # puts the video in the pane for you to open. Works with shot too
tldp prove NAME live 'rex-browser-do check https://example.com/pricing "New plan"'   # only done once the page says so
```

`check` opens the page signed in, in a tab of its own, and closes it again.

## With rex-recorder and rex-dailies

[rex-recorder](https://github.com/hung-eggie-do-covergo/rex-recorder) asks you to say a line, and [rex-dailies](https://github.com/hung-eggie-do-covergo/rex-dailies) shows you a draft video and brings back your notes.
Both open pages on your device too. If you have them:

- **They take turns.** A page opens by itself only when you did nothing in another one for a minute, and the one that has waited longest goes
  first. Meanwhile the row at the top says what else is waiting. Tap that to go there.
- **They are tabs here**, next to the websites. Switching away and back loses nothing. While you record, nothing takes the page away.
- **Their pages run on your device**, not in the Mac's Chrome, as they need its sound and microphone.

An agent can also have you look at a recording of its tab in rex-dailies. It gets your notes, each with the step it is about:

```sh
rex-browser-do record stop --ask
```

## When it closes

The browser starts by itself when an agent needs it, and cleans up after itself:

- An agent's tabs close when it runs `close`, or a minute or two after its terminal is closed.
- Chrome quits five minutes after the last page is closed, or after two hours without use. Not while you are looking at it.
- Logins that a site keeps are still there next time. Bitwarden is locked again.

One that you started with `rex-browser-web` runs until you press Ctrl+C.

## The Mac's whole screen

This is a last resort. Some sites refuse a browser that a program controls, and some passkey windows only show on the Mac. An agent can then ask with the whole screen:

```sh
rex-browser-do ask --screen "Sign in to Cloudflare"
```

1. Tap **Show the Mac's screen**, which glows in Rex's colours, and sign in with your name and password on that Mac. The browser starts again as a normal window, on the same
   page, and comes to the front.
2. Do what it needs. **+** and **−** zoom, **Move** drags the zoomed screen around, and **Keyboard** types.
3. Tap **Done**. The window goes back to the page you know, and the agent carries on with your login. That takes a few seconds.

It is the Mac's own Screen Sharing, so turn that on first, in **System Settings > General > Sharing**. It closes after 5 minutes without use.

- **You can also open it yourself**, without an agent asking: tap **⋮**, then **Show the Mac's screen**. If you leave without tapping Done, the browser goes
  back by itself after two minutes.
- **Only you can open it.** An agent can ask for it, but gets no picture of it.
- **It doesn't save or log** your password or what you type.
- **Your extensions are there too**, such as Bitwarden, which you unlock again. One you added just now comes after the browser's next start.
- Other agents have to wait meanwhile. Their tabs close and open again afterwards, so what they typed but didn't send is lost.
- A site can still refuse the browser once a program controls it again.
- It also works for an agent without a tab here, such as one that uses your everyday Chrome. Then no window is opened for you.
- It is slower than the page, and fiddly on a small screen.

## Safety

- **It never opens your everyday Chrome profile.** On first start it makes its own, called Rex Browser, in
  `~/Library/Application Support/rex-browser`, and uses that every time. You won't find it in Chrome's profile menu.
- **An agent can use whatever you are signed in to there**, so only sign in to what it may use. It can't open an extension's pages, see a
  password with `look`, or use a tab while you have it.
- **It listens on this Mac only.** Your device reaches it through Rex.
- **The link holds a secret** that changes every run. Whoever has the link and can reach the port controls that Chrome and can tell your
  agent what to do, so don't share it.
- **It doesn't log or save** what you type or the pictures, except screenshots and recordings that you or an agent make. Those are deleted
  when it closes, unless they were saved somewhere. A recording that you were asked to look at with `record stop --ask` is kept for 30 days. Chrome's own password saving is off.

This guards against mistakes, not against a malicious program: anything running as you on the Mac can get around it. [How it works](design.md#security)
has the details.

## What doesn't work

- Sites with strict bot checks, such as claude.ai and Cloudflare's dashboard, may not let you in. They can tell that a program controls this
  Chrome, and rex-browser doesn't hide it. Signing in with [the whole screen](#the-macs-whole-screen) can help.
- Dropdown menus (`<select>`) don't show their list on your device. Agents can choose from them.
- Agents only see frames from another site as a picture.
- Passkeys from iCloud, the Mac, a security key or a phone's QR code. In the page only an extension's can work, such as Bitwarden's.
- HTTP password prompts, and downloads or uploads by you. Agents can do both, with files on the Mac.
- Chrome is a normal app on the Mac, hidden as with Cmd+H, and shows for a moment when a window opens.
- One copy at a time per profile.

## When something is wrong

| It says | Try |
| --- | --- |
| `rex-browser didn't start` | Run `./rex-browser-web` in the rex-browser folder to see why. Chrome has to be in Applications. |
| `No device is connected to Rex`, or `iPad is not connected to Rex` | Open Rex on the device. `rex client ls` on the Mac shows what is connected. |
| `Rex couldn't open it on iPad` | Turn on Remote Control in Rex on the device. Right after Rex restarts there, wait a minute: the old connection can still be listed. |
| `rex-browser is already open` | Another copy has the profile. Quit that one, or run the `kill` command it prints. |
| `The terminal version has this profile open` | Quit `rex-browser` with Ctrl+Q. |
| `Open the whole link that rex-browser-web printed` | The link is from an earlier run. Run `rex-browser-do show`. |
| `Your user has your tab for now` | You paused the agent, or it asked you for something. Tap **Resume** or **Done**. |
| `Recordings need ffmpeg` | `brew install ffmpeg` |

For anything else, [open an issue](https://github.com/hung-eggie-do-covergo/rex-browser/issues).
