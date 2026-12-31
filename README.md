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

## Present with it

Your agent does the clicking, and you do the talking. Press **Present** while it works: it shows what it does next, and waits for your **Next**.
Write a line for each step if you like, on this device or on a second one that the others don't see.

<img src="docs/present.gif" width="100%" alt="A person presses Present while an agent works on an order. The page says Next: Type in Total. They write The total is wrong, so I fix it, and press Next, and the agent corrects the total. The same with the button Approve. Then the page offers Make the film.">

*The real page. The shop is made up, and the person and the agent are scripted.* [More on presenting](docs/guide.md#present-by-yourself).

## Good to know

**It only works with Rex, and it only works because of Rex.** Rex carries the page to your other devices, tells you when an agent
needs you, and lets you talk to that agent from the page. Sorry, tmux, herdr, Zellij and friends. We still love you.

It isn't made by the people behind Rex, and the dinosaur in the logo is based on theirs.

## Install

You need a Mac with Apple silicon, Google Chrome, and Rex on the Mac and the iPad.

```sh
mkdir rex-browser && cd rex-browser
curl -L https://github.com/hung-eggie-do-covergo/rex-browser/releases/latest/download/rex-browser-macos-arm64.tar.gz | tar xz
```

Then let your agent use it, here Claude Code:

```sh
mkdir -p ~/.local/bin ~/.claude/skills
ln -s "$PWD/rex-browser-do" ~/.local/bin/
ln -s "$PWD/skill/rex-browser" ~/.claude/skills/
```

In Rex on the iPad, turn on **Remote Control** in the settings. That lets the Mac open a page there.

[More on installing](docs/install.md): downloading it by hand, running from the source, updating and uninstalling.

## Use

Ask your agent for something that needs a login. It runs commands like these:

```sh
rex-browser-do open https://github.com/settings/profile
rex-browser-do ask "Sign in to GitHub"    # opens on your device, and waits until you tap Done
rex-browser-do look                       # the page as text, with a [number] for each thing to use
rex-browser-do click 9
```

- **You can use its tab while it works.** **Pause** makes it wait.
- **Talk** to the agent from the page, or **Point** at something and say what is wrong with it.
- **Get told** when it needs you, by a notification from Rex on a Mac. On an iPad, Rex only marks the tab for now.
- **Files:** it can upload them from the Mac, and download them without a window for you to click away.
- **Screenshots and recordings** cost the agent few tokens, and give you a video.
- **Extensions** from the Chrome Web Store work, such as Bitwarden.
- **It has a Chrome profile of its own.** Your everyday one is never opened, and only this Mac can reach the page, except through Rex.

An agent can use whatever you are signed in to there, so only sign in to what it may use. Some sites, such as claude.ai, refuse a Chrome that a program controls.

## More

- [The guide](docs/guide.md): a first sign-in, everything on the page, safety, what doesn't work, and what to do when something is wrong
- [The reference](docs/reference.md): every command and option
- [How it works](docs/design.md): the design, security and code

## Others like it

[terminal-browser](https://github.com/zenbu-labs/terminal-browser), [casty](https://github.com/sanohiro/casty),
[awrit](https://github.com/chase/awrit) and [herdr-browser](https://github.com/ogulcancelik/herdr-browser) also show a browser
in a terminal. Look there first if that is what you want.

## License

[Apache-2.0](LICENSE), except [noVNC](https://github.com/novnc/noVNC) in `lib/novnc.js`, which is MPL-2.0 with parts under MIT and BSD. Not affiliated with Superlogical, Anthropic, Google or Bitwarden.

## Better with rex-recorder and rex-dailies

[![Better with rex-recorder and rex-dailies: the page's list of tabs, with a website, a draft video to watch, and a line to record that is waiting](docs/better-with-rex-tools.png)](docs/guide.md#with-rex-recorder-and-rex-dailies)

<table>
<tr>
<td width="50%"><a href="https://github.com/hung-eggie-do-covergo/rex-recorder"><img src="docs/better-with-rex-recorder.png" alt="Better with rex-recorder: a line to say is open as a tab in the page, and the recording runs"></a></td>
<td width="50%"><a href="https://github.com/hung-eggie-do-covergo/rex-dailies"><img src="docs/better-with-rex-dailies.png" alt="Better with rex-dailies: a draft video is open as a tab in the page, with a note on one spot"></a></td>
</tr>
<tr>
<td><a href="https://github.com/hung-eggie-do-covergo/rex-recorder">rex-recorder</a> gets your voice when an agent needs it.</td>
<td><a href="https://github.com/hung-eggie-do-covergo/rex-dailies">rex-dailies</a> shows you a draft video, and your agent gets your notes.</td>
</tr>
</table>

**Present once, and keep the film.** Turn on your voice while you present. The agent performs the demo again to your words, and the film opens by itself for your notes.

<img src="docs/together.gif" width="100%" alt="A person presents an order page and keeps their voice, with rex-recorder's strip under the page. They press Make the film. The agent performs the steps again, the film opens in rex-dailies, and they write a note on one step.">

<table>
<tr>
<td width="50%"><img src="docs/together-voice.png" alt="The line to say over the page, and rex-recorder's strip below it, recording"></td>
<td width="50%"><img src="docs/together-note.png" alt="The film in rex-dailies, with its lines and steps beside it, and a note on the step Clicking Approve"></td>
</tr>
<tr>
<td>Your voice, line by line, while you present.</td>
<td>A note on a step, which your agent gets with the frame.</td>
</tr>
</table>

*The real three tools, sped up. The shop is made up, the person is scripted, and the voice is the Mac's.*

Each works alone. [More about the three together](docs/guide.md#with-rex-recorder-and-rex-dailies).

## Better with tl;dp

[![Better with tl;dp: the page shows what your agent is on, what comes next and what waits for you](docs/better-with-tldp.png)](https://github.com/hung-eggie-do-covergo/tldp)

[tl;dp](https://github.com/hung-eggie-do-covergo/tldp) is a side pane for your coding agent. With it, the page shows the agent's
steps, and when the agent needs you in the browser, that shows in the pane. [More about the two together](docs/guide.md#with-tldp).
