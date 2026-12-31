# ![HyperZap](docs/banner.png)

**English** · [Deutsch](README.de.md)

Remember flipping through TV channels? This time you pick what’s on. Choose **two to five movies or episodes** to make your own channels. Each video pauses when you switch away, so you can come back without missing a scene.

## Build your rotation

Open **HyperZap → Add** for suggestions from **Continue Watching**, **Next Up** and **Recently Added**. You can also search for movies, shows and episodes. Enable **Options → Show plus button on media cards** to add titles from movie and episode artwork, including season lists and the [MediaSphere](https://github.com/Geisinius/MediaSphere) wall. This is off by default.

| Default Jellyfin interface (0.5.0) | With custom CSS (0.5.0) |
|:---:|:---:|
| [![HyperZap · Default Jellyfin interface](docs/preview.png)](docs/preview.png) | [![HyperZap · With custom CSS](docs/preview-custom.png)](docs/preview-custom.png) |

In **Rotation**, move a title up with **↑**. Choose the mint **▶ Start** button or click the title you want to watch first. Switch channels with the mouse wheel, a vertical swipe or **↑ / ↓**.

**Skip a title:** Use the pause icon to skip a title until you add it back with ▶. It still occupies a slot. Reopening HyperZap picks up your current Jellyfin progress. The menu opens over your library.

## From the player

<p align="center"><img src="docs/player.png" width="560" alt="Bottom player controls showing the HyperZap menu, timer and power button beside subtitles"></p>

Look for the **video library icon** next to subtitles. It adds the current video to your rotation and lets you pick more titles while it keeps playing. The other controls appear automatically:

- **Timer:** During rotation, click the timer to toggle auto-switching. Scroll over it to adjust the interval one second at a time. The countdown stops while playback is paused, a video loads or you edit the list.
- **Power:** Start a rotation when ready or stop it while keeping the current video playing. The dark **⏻ Off** button in the menu also stops rotation. Your list stays saved.

Want a video you paused manually to stay paused when you switch back? Turn off **Play automatically when switching** in **Options**.

If the current video is missing, find it above the search box in **Add**. With five slots taken, **Free a slot** takes you to the list to free a slot.

Switch away before skipping or removing the current title. If all five slots are taken, free one to bring in the video you are watching. **Remove others** keeps it playing on its own. The timer only appears during rotation. Browser Back ends playback and stops the timer.

## Installation

For Jellyfin Web in a browser. Tested with Server 12.4 and File Transformation 3.0.3.0. The plugin uses German labels. HyperZap is hidden in TV mode.

1. Install [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) and restart the server.
2. Add the [plugin catalog](https://github.com/Geisinius/jellyfin-plugins) if needed, then install **HyperZap**.
3. Restart the server and refresh the web app with **Ctrl+F5**.

Independent plugin. Not affiliated with the Jellyfin project.

[GPL-3.0-only](LICENSE) · [Build](BUILD.md) · [Image credits](docs/credits.md)
