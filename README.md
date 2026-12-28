![rex-browser: a browser you and your agents share](docs/banner.png)

# rex-browser

**A browser you and your agents share.** Local-first, open source, and in any Rex session.

When your coding agent gets stuck at a login, you sign in from your iPad, and it carries on.

rex-browser runs Chrome on your Mac. Your agent uses it from the command line, and you can see and use it on your iPad or
another Mac, through the [Rex](https://www.superlogical.com/rex) app. You tap, scroll and type there, and it happens in the
Chrome on the first Mac. The login stays there, where your agent needs it.

<img src="docs/ipad.gif" width="100%" alt="An iPad on a desk. An agent books a table on it by itself: the day, 4 guests, the time. Then the page asks for a sign-in, and a person starts typing on the iPad's keyboard.">

*Filmed on a real iPad, 1.5 times as fast. The website is made up, and the agent's steps are scripted.*

<table>
<tr>
<th width="50%">It asks, you sign in, it carries on</th>
<th width="50%">Talk to it from the page</th>
</tr>
<tr>
<td><img src="docs/demo.gif" alt="An agent fills in a booking form and asks for a sign-in. A person signs in and taps Done. Then they point at the time, type &quot;Make it 8 pm&quot;, and the agent changes it."></td>
<td><img src="docs/talk.gif" alt="In Rex on an iPad, a page to book a table opens over the terminal. A person taps Talk and types &quot;Two more friends are coming, and can we do 8 pm?&quot;. The agent picks 6 guests and 8:00. They type &quot;Perfect, book it&quot;, and it books the table."></td>
</tr>
<tr>
<td valign="top"><em>The real page, on a test website. The taps and the agent are scripted.</em></td>
<td valign="top"><em>A real iPad and a real agent, at real speed. A script does the tapping and typing.</em></td>
</tr>
</table>

## Good to know

**It only works with Rex, and it only works because of Rex.** Rex carries the page to your other devices, tells you when an agent
needs you, and lets you talk to that agent from the page. Sorry, tmux, herdr, Zellij and friends. We still love you.

It is a prototype: one person has used it, on one Mac and one iPad. It isn't made by the people behind Rex, and the dinosaur in the logo is based on theirs.

## Set up

You need a Mac with Apple silicon, Google Chrome, and Rex on the Mac and the iPad.

Install it from the terminal:

```sh
mkdir rex-browser && cd rex-browser
curl -L https://github.com/hung-eggie-do-covergo/rex-browser/releases/latest/download/rex-browser-macos-arm64.tar.gz | tar xz
```

Or download it by hand:

1. [Download rex-browser](https://github.com/hung-eggie-do-covergo/rex-browser/releases/latest/download/rex-browser-macos-arm64.tar.gz)
   and double-click the file to unpack it.
2. In a terminal, go to the unpacked folder and run `./rex-browser-do --help`. The first time, macOS says it can't check the file. Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down to the message about rex-browser, and click **Open Anyway**.
4. Run `./rex-browser-do --help` again and click **Open**. macOS won't ask after that.

To run it from the source instead, clone this repo. That needs Node 22 or newer. It is also the way for an Intel Mac, but nobody has tried that yet.

In Rex on the iPad, turn on Remote Control in the settings. That lets the Mac open a page there.

To let your agent use it, put the command on your path and add the skill, here for Claude Code:

```sh
ln -s "$PWD/rex-browser-do" ~/.local/bin/
ln -s "$PWD/skill/rex-browser" ~/.claude/skills/
```

## Your agent uses it

```sh
rex-browser-do open https://github.com/settings/profile
rex-browser-do look                       # the page as text, with a [number] for each thing to use
rex-browser-do type 2 "New name"
rex-browser-do click 9
rex-browser-do ask "Sign in to GitHub"    # opens on your device, and waits until you tap Done
```

The browser starts by itself. An agent's tabs close when it says it is finished, or when its terminal is closed. Chrome quits five
minutes after the last tab is closed, or after two hours without use. `rex-browser-do --help` lists every command.

### Pictures and recordings

```sh
rex-browser-do shot                       # small by default, about 530 tokens
rex-browser-do shot 7                     # only thing number 7, often under 100
rex-browser-do record start
rex-browser-do record stop --to demo.mp4  # a video for you, and one cheap picture of the steps for the agent
```

Each prints what it costs the agent to look at. The agent doesn't have to open the video: it gets the steps as text and up to six
moments in one picture. A place in a small shot still works with `click X Y`. Recording needs [ffmpeg](https://ffmpeg.org)
(`brew install ffmpeg`), stops after 5 minutes, and pauses while you have the tab. What an agent typed isn't in the text, but it
can be seen in the pictures, except passwords.

### Only in Rex

rex-browser knows which Rex terminal each agent runs in, so the page and the terminal work together:

- **You get told.** `ask` marks the agent's tab in Rex as waiting, with its message. On a Mac, Rex can turn that into a
  notification, a sound and a Dock badge, as you set it in Settings > Notifications. On an iPad it only marks the tab for now.
- **Talk** shows the agent's live terminal under the page. What you type there goes to the agent, and it keeps its tab.
- **Point** at something on the page and say what is wrong with it. The agent gets the exact button or field, with a number to use it by.
  Or drag a box over an area: the agent gets a picture of just that, and what is inside it.
- **Open in Rex** brings the agent's terminal to the front.

### With tldp

If the agent has a tldp status pane in its Rex terminal, the browser uses it. The page shows its steps, what it is on and what
waits for you, if your tldp has `tldp state`. And from the command line:

```sh
rex-browser-do ask "Sign in to GitHub"                 # also shows in the pane as waiting on you, until you tap Done
rex-browser-do record stop --review "Is this right?"   # puts the video in the pane for you to open. Works with shot too
tldp prove NAME live 'rex-browser-do check https://example.com/pricing "New plan"'   # only done once the page says so
```

`check` opens the page signed in, in a tab of its own, and closes it again.

### When it needs you

- **Each agent has tabs of its own**, and can't use another's.
- **When an agent asks**, a bar at the top says what it needs. Tap **Done**, or **Can't do it**. If several ask, they take turns.
- **You can tell when an agent has a tab**: a row at the top says so, and the page has a frame in Rex's colours.
- **You can use an agent's tab while it works.** Nothing you do there stops it.
- **Pause** makes it wait until you tap **Resume**. Do that before you type a password it didn't ask you for, as you share one
  keyboard focus.
- **It opens on the device you used last**, or the one that connected to Rex last. `--on iPad` picks one.

## You use it

```sh
./rex-browser-web --client iPad https://github.com/login
```

`iPad` is the device's name in `rex client ls`. The page opens on the iPad by itself.

- **Tap, drag and flick** as on any page. Tapping a text field brings up the keyboard.
- **Tap the site's name** to go somewhere else.
- **The number** is how many tabs there are. Tap it to see them, and which agent has which.
- **Cursors**, in the ⋮ menu, has six looks for your cursor and six for the agent's. Each device remembers its own. Where there
  is no cursor, such as on an iPad, yours shows where you tap.
- **The ⋮ menu** saves a screenshot or a recording to your device, hides the toolbar, adds an extension, and sets the picture
  while the page moves: Automatic is as sharp as your connection allows, Sharp never gets lighter, and Smooth starts light for
  the highest frame rate.

Ctrl+C on the Mac stops it and closes Chrome. Logins that a site keeps are still there next time.

### Extensions

Nothing is built in. Tap **⋮**, then **Add an extension** to open the Chrome Web Store, and add one as usual. You see what it asks for on your
device before it is added. To remove it, hold its icon, or right-click it.

- Each one gets an icon in the bar, which opens its popup as a page. **Back** returns to the site.
- New versions are looked for once a day and used from the next start. One that asks for more is skipped: remove it and add it again.
- Extensions that act on the current tab from their popup may not work, because the popup is a tab of its own.

With Bitwarden, you can fill in passwords and use the passkeys it keeps. It locks again whenever Chrome closes. I tested its
passkeys in the terminal version below, but not yet on the iPad page.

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

- **It never opens your everyday Chrome profile.** On first start it makes its own, called Rex Browser, in
  `~/Library/Application Support/rex-browser`, and uses that every time. Chrome doesn't let a program control the everyday one, so
  you won't find it in Chrome's profile menu.
- **It listens on loopback only.** The iPad reaches it through Rex.
- **The link holds a secret** that changes every run. Whoever has the link and can reach the port controls that Chrome, so don't share it.
- **The page can type to your agents**, but only to one that has a tab here, and never into a plain shell. So whoever has the
  link can tell your agent what to do.
- **An agent can use whatever you are signed in to there**, so only sign in to what it may use. It can't open an extension's pages,
  see a password you typed with `look`, or use a tab while you have it. This guards against mistakes, not against a malicious
  program: anything running as you on the Mac can get around it.
- **Chrome's DevTools port is off.** `--devtools` turns it on, for Playwright and the like, and then any program on the Mac can
  control everything in that Chrome, including an unlocked password manager. The terminal version always has it on.
- **It doesn't log or save** what you type or the pictures, except screenshots and recordings that you or an agent make. Those
  are deleted when it closes, unless they were saved somewhere, and Chrome's own password saving is off.

## What doesn't work

- Sites with strict bot checks, such as claude.ai and Cloudflare's dashboard, may not let you in. They can tell that a program controls this Chrome.
- Dropdown menus (`<select>`) don't show their list on your device. Agents can choose from them.
- Agents only see frames from another site as a picture.
- Passkeys from iCloud, the Mac, a security key or a phone's QR code. Only an extension's can work, such as Bitwarden's.
- Downloads, file uploads and HTTP password prompts.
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

[Apache-2.0](LICENSE). Not affiliated with Superlogical, Anthropic, Google or Bitwarden.

## Better with tl;dp

[![Better with tl;dp: the page shows what your agent is on, what comes next and what waits for you](docs/better-with-tldp.png)](https://github.com/hung-eggie-do-covergo/tldp)

[tl;dp](https://github.com/hung-eggie-do-covergo/tldp) is a side pane for your coding agent. With it, the page shows the agent's
steps, and when the agent needs you in the browser, that shows in the pane. [More about the two together](#with-tldp).
