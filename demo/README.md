# Demo video

`repeats-demo.mp4` shows in 57 seconds what a student does on the site: find a course as a guest, set the exam date, answer a week of questions, retry the missed ones, and try quick recall. It is 1920×1080 and has no sound; the captions carry it.

It is made with [HyperFrames](https://hyperframes.heygen.com), which renders `index.html` to a video. The folder is not part of the site and is not deployed.

- `index.html`: the video itself, with its captions, colours, camera moves and end card.
- `record.mjs`: records the live site in a fresh guest browser, one clip per step.
- `assets/footage/`: the six clips it recorded, and `cursor.js`, the path the pointer took through them.
- `assets/fonts/`: the site's fonts, with their licence.

## Making it again

Needs Node 22.19 or later, ffmpeg and Google Chrome.

```
cd demo
npm install
npm run record    # only when the site has changed; set CHROME if Chrome is not in its usual place
npm run check     # looks for hidden, cut off or low contrast text
npm run render    # writes repeats-demo.mp4
```

A new recording comes out a little longer or shorter each time. When it does, set each clip's `data-start` and `data-duration` in `index.html` to follow the one before, using the lengths in `cursor.js` rounded to a thirtieth of a second.

The recorder answers Week 1 of one course with fixed letters, two of them wrong on purpose. If that week's questions change, change `ANSWERS` in `record.mjs` too.

The questions shown are NPTEL's, shared under CC BY-NC-SA 4.0.
