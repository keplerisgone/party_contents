# Audio Setup Instructions

To enable Background Music (BGM) and Sound Effects (SFX), please follow these steps:

1. **Prepare Audio Files**:
   - Get an MP3 file for background music and rename it to `bgm.mp3`.
   - Get an MP3 file for the reveal effect and rename it to `reveal.mp3`.

2. **Place Files**:
   - Move these files into the `public/assets/` folder inside the `the_you_quiz` directory.
   - Initial path: `.../party_contents/the_you_quiz/public/assets/`

3. **Browser Policy**:
   - Modern browsers block auto-playing audio. The BGM will likely start playing only *after* you interact with the page (click a button).
   - In `host.js`, the code attempts to load these files. If they are missing, it might log an error but the game will work fine without sound.

4. **Customization**:
   - If you want to change the filenames, edit `public/js/host.js` lines 14-15:
     ```javascript
     const bgm = new Audio('/assets/your_bgm_file.mp3');
     const sfxReveal = new Audio('/assets/your_sfx.mp3');
     ```
