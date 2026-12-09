# Inkstroke 墨線

A 3D one-on-one fighting game painted in ink, made for OpenGame Jam #1.

Four martial artists, four styles: Wing Chun, Taekwondo, Karate and Muay Thai. Strings, launchers, wall splats, ink arts and rage arts on brush-painted stages. Arcade, Versus CPU, local 2P, online duels, Training and Combo Trials, with keyboard or gamepad.

**Play in the browser**

- OpenGame: https://opengame.io/g/kfkj2ry3gp
- itch.io: https://kongssi.itch.io/inkstroke

## Is it safe to play?

This repository is public so anyone can check.

- **No server.** The game is a set of static files (HTML, JavaScript, CSS, music). There is no backend, account, login, form, payment, ad or analytics code.
- **Nothing leaves your browser,** except during an online duel. Settings (mute, graphics) are kept in your browser's `localStorage`.
- **Online duels** connect the two players' browsers directly (WebRTC through [PeerJS](https://peerjs.com)). PeerJS's public broker only introduces the two players by their 4-letter room code. As with any peer-to-peer game, the two players can see each other's IP address, so share a room code only with people you know.
- **What the other player sends is validated.** Every message from the other side is checked against the exact shape the game sends and dropped otherwise ([`src/net.js`](src/net.js), `valid()`).

To see it for yourself, open the browser's developer tools (F12) while playing:

- **Network** lists only the game's own files, plus the PeerJS broker when you open ONLINE.
- **Application** shows no cookies and only a few settings in Local Storage.

## Run it locally

```sh
npm install
npm run dev
```

`npm run build` writes the static game to `dist/`.

The music files are not in this repository, because their licence does not allow redistributing them on their own. The game runs silently without them. To hear it, download the tracks listed in [`public/music/CREDITS.txt`](public/music/CREDITS.txt) from Pixabay and save them under the file names given there.

## Layout

| Path | What it is |
| --- | --- |
| `src/main.js` | game loop, modes, menus, online lockstep |
| `src/fighter.js`, `src/moves.js` | fighters, frame data, move lists |
| `src/ai.js` | CPU opponent |
| `src/cine.js`, `src/victory.js` | ink art and rage art cinematics, the victory film |
| `src/hud.js`, `src/style.css` | HUD and screens |
| `src/fx.js`, `src/post.js`, `src/background.js`, `src/arena.js` | ink effects, the ink post-process, stages |
| `src/net.js` | peer-to-peer online duels |
| `src/mocap.json` | animation data baked from motion-capture clips |
| `tools/` | the scripts that bake the animation data |

## Credits

- Built with [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), using [Vite](https://vitejs.dev).
- Character animation is based on motion capture from Adobe Mixamo, baked into `src/mocap.json`. The source clips are not included.
- Music is from Pixabay, under the Pixabay Content License. The titles and authors are in [`public/music/CREDITS.txt`](public/music/CREDITS.txt). Some tracks are marked as AI-generated.
- Made with the help of Claude.

## Licence

© 2026 kongssi. All rights reserved. The source is public so it can be read and checked; it is not licensed for reuse.
