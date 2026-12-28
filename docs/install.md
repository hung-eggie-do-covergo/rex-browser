# Install rex-browser

You need a Mac with Apple silicon, Google Chrome in Applications, and [Rex](https://www.superlogical.com/rex) on that Mac and on
the device you want to see the page on, such as an iPad. For recordings you also need [ffmpeg](https://ffmpeg.org).

[From the terminal](#from-the-terminal) · [By hand](#by-hand) · [From the source](#from-the-source) · [Set up Rex](#set-up-rex) ·
[Set up your agent](#set-up-your-agent) · [Check that it works](#check-that-it-works) · [Update](#update) · [Uninstall](#uninstall)

## From the terminal

Go to the folder where you want to keep it, then:

```sh
mkdir rex-browser && cd rex-browser
curl -L https://github.com/hung-eggie-do-covergo/rex-browser/releases/latest/download/rex-browser-macos-arm64.tar.gz | tar xz
```

## By hand

1. [Download rex-browser](https://github.com/hung-eggie-do-covergo/rex-browser/releases/latest/download/rex-browser-macos-arm64.tar.gz)
   and double-click the file to unpack it.
2. In a terminal, go to the unpacked folder and run `./rex-browser-do --help`. The first time, macOS says it can't check the file. Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down to the message about rex-browser, and click **Open Anyway**.
4. Run `./rex-browser-do --help` again and click **Open**. macOS won't ask after that.

## From the source

This needs Node 22 or newer. It is also the way for an Intel Mac, but nobody has tried that yet.

```sh
git clone https://github.com/hung-eggie-do-covergo/rex-browser
cd rex-browser
```

## Set up Rex

On each device that should show the page, turn on **Remote Control** in Rex's settings. That lets the Mac open a page there.
`rex client ls` on the Mac lists the devices that are connected.

## Set up your agent

In the rex-browser folder, put the command on your path and add the skill, here for Claude Code:

```sh
mkdir -p ~/.local/bin ~/.claude/skills
ln -s "$PWD/rex-browser-do" ~/.local/bin/
ln -s "$PWD/skill/rex-browser" ~/.claude/skills/
```

`~/.local/bin` has to be in your `PATH`. An agent that is already running may need a new session to see the skill. For another
agent, link the skill into the folder it reads skills from. Only Claude Code has been tried.

## Check that it works

```sh
rex-browser-do open https://example.com
rex-browser-do show     # opens it on your device
rex-browser-do close
```

If it doesn't, see [When something is wrong](guide.md#when-something-is-wrong).

## Update

Run `rex-browser-do quit`, which closes the browser for every agent. Then, in the rex-browser folder, run the `curl` line again,
or `git pull` if you run it from the source. The links keep working.

## Uninstall

```sh
rex-browser-do quit
rm ~/.local/bin/rex-browser-do ~/.claude/skills/rex-browser
```

Then delete the rex-browser folder. Your logins and extensions are in `~/Library/Application Support/rex-browser`: delete that too
if you don't want to keep them.
