# portfolio_av — Spec

Status: M1 in progress (branch `m1`). Last updated 2026-12-03.
Replaces amberyang.me once Amber approves the new site.

## 1. Purpose

- Owner: Amber Yang, Computer Engineering, University of Waterloo, graduating May 2027.
- Goal: a new grad software engineering role, preferably at a physical AI or autonomous vehicle (AV) company.
- Audience: anyone, with recruiters and AV engineers as the main readers.
- Message: **make autonomy accessible to anyone.**
- Pitch: Amber builds the interfaces between people and autonomous machines (rider apps, in-cabin screens, 3D tools for sensor data). The site itself (WebGL, sensor view) is the proof.

## 2. Experience at a glance

- Format: a tour in first-person view (POV) that **plays on its own** from start to end (changed from scroll-driven after Amber's review). One rider takes six rides, one for each internship, in chronological order. Scrolling does nothing; a hint says so if the user tries.
- Target length: about **2 minutes**. The landing lasts about 7 s and can be skipped. Each ride lasts 18–32 s. The camera never zooms on its own, so road events (turns, stops, lane changes) stay in view.
- Name, role and a **"Minimal version"** link are visible from the first frame.
- **Cards:** click (or tap) a ride's info object to zoom in on it; the tour stops. Click outside it, press Play or press Esc to zoom out; the tour carries on. Until the visitor has opened a card once, the card pulses softly; it also shows a ring on hover. A caption in ride 1 says so.
- Controls: a pill at the bottom with **Pause/Play**, **Sound** and **Next** (its label changes: Skip intro, Next stop, Finish). Keys: Space pauses, Left and Right arrows move between stops. **Drag** the view to look around; the view returns forward when a card is zoomed in or after 6 s without input. With reduced motion set, the tour starts paused.
- A blink to black between rides.
- A **route bar** at the top shows six stops. It shows progress, and a click jumps to a ride. It also serves as navigation for keyboard and screen-reader users.

## 3. Landing

1. Side view of a conventional car. A faceless, stylized driver holds the steering wheel.
2. Exploded view **without labels**. The parts lift off one by one and fade: steering wheel, pedals, gear shifter, dashboard, mirrors, wipers, engine, fuel tank, exhaust.
3. The body reshapes into the ride 1 pod. The driver lets go, picks up a book and reads.
4. Scrolling moves the camera to the driver's window. A blink (the same motif as between rides) carries it into the driver's seat. The view turns forward, and ride 1 starts.

- Plays on its own in about 7 s; Next ("Skip intro") skips it.
- Built: the car and the pod are Blender models (`tools/blender/kit.py`). The landing pod has an open cabin (the body dips to the floor, with door panels), so the rider is visible as the camera comes up to the window; the rider wears a light top so they read against the dark cabin. The parts fly out one by one; then a glowing frame sweeps from front to back, and the sedan becomes the pod behind it (clipping planes).

## 4. Rides

Each ride changes the vehicle shape, the seat, the activity, the scenery and the road event. Each ride shows one accessibility feature. The info object zooms in to present the content, then zooms out, and the ride continues.

| # | Internship | Seat and vehicle | Info object | Scenery | Road event | Accessibility |
|---|---|---|---|---|---|---|
| 1 | Reebee — Frontend Engineering Intern, Sep–Dec 2022 | Front row, facing forward (2-seat pod) | Tablet on the lap: flyers, with the intro first | City market street | Red light | Voice command "Let's go" |
| 2 | Ford of Canada — Frontend Engineering Intern, May–Aug 2023 | Facing backward, to see traffic behind (shuttle) | Booking calendar on a fold-out table | Suburbs, service centre | Pedestrian crossing | Low-floor ramp at boarding |
| 3 | Arctic Wolf — Frontend Engineering Intern, Jan–Apr 2024 | Reclined under a glass roof (sleeper) | Security dashboard on a held tablet | Forest highway, tunnel | Lane change | Screen reader announces the lane change |
| 4 | 1Password — Software Engineering Intern, Jan–Apr 2025 | Back row, seats face each other (people mover) | Web extension built from blocks on a table | Coast road | Right turn | Wheelchair bay with tie-down |
| 5 | 1Password — Software Engineering Intern, Jan–Apr 2026 | Side-facing lounge (lounge van) | Laptop next to lunch; award on a shelf | Bridge and harbour | Urgent stop (the lunch slides) | Large-text, high-contrast mode |
| 6 | Lindy — Software Engineering Intern, Sep–Dec 2026 | Front row, facing forward | Sketchbook of components | Downtown waterfront | View turns right to a roadside banner; the car finds a spot and pulls over | Haptic "arrived" signal and the door opens |

**Ride 1 intro** (on the tablet, before the Reebee content): "Hi, my name is Amber. Computer engineering student at University of Waterloo… Let's start the ride."

**Ride 6 banner**: name, "Looking for new grad SWE roles in physical AI and autonomy", May 2027. The final text needs Amber's approval. It is a real billboard in the world (a canvas texture drawn from the hidden #banner text), so the cabin hides it like any sign; the light stands on the far side and the rider leans toward the door window to read it while waiting at the red light.

**Ending**: the car pulls over, the rider gets out, and the contact info appears as a **trip receipt**:
- Six rides as line items, with company, title, dates and the key metric.
- The route distance and the visitor's actual tour time.
- Skills as line items.
- Email (personal address), LinkedIn (linkedin.com/in/amberyang17), GitHub (github.com/AmberY17) and the résumé PDF download.

### Content (from the résumé; titles match the résumé for now)
1. Reebee: 21% month-over-month growth; made a static flyer app (2M+ monthly users) dynamic and responsive; migrated it to TypeScript with 400+ tests.
2. Ford of Canada: end-to-end service booking flow; 5 pages, 30+ React components, 10+ Node.js endpoints.
3. Arctic Wolf: 400+ tests, zero regressions, 90% coverage; refactored into 40+ components.
4. 1Password (2025): new web extension; 12+ components; 75% less navigation friction for 180,000+ corporate clients.
5. 1Password (2026): smart autocomplete cut manual entry by 60%; icons load 5x faster; Intern Striver award.
6. Lindy: first design system across 7 products (53K+ one-off style values reduced to 0); secure sign-in for an LLM browser agent.

All content lives in **one data file**. The tour, the receipt and the minimal page all read from it, so a change of title is one edit.

## 5. Look and feel

- **Stylized realism. The cabin is detailed and the outside is soft.** The cabin is modelled and lit in Blender with baked lighting, generated by scripts in the repo; Amber does no modelling. The outside is simple shapes with haze, warm light and slight motion blur, like a view through glass at speed.
- About as much cabin interior as outside view in each frame.
- **People:** faceless, stylized figures. Info objects rest on tables, mounts or the lap. Hands appear only at the edge of the frame, and only when an object must be held.
- **Palette:** #F6E7D2 cream, #D9A066 amber, #7A4E3A brown, #E4572E accent, #243B4A navy. Trees stay green.
- **Time of day:** the sky and the sun follow the visitor's local clock. Everything is graded warm: noon is creamy, golden hour is golden, and night is navy with orange streetlights.
- **No weather and no seasons**: no snow, no rain, no autumn leaves. Exception: fogged glass inside the car (easter egg).
- **Invented route** that covers city, suburbs, forest highway, coast, bridge and harbour, and downtown waterfront.
- Company names appear as plain text, never as logos.

## 6. Features

- **Sensor view toggle:** a single button. The outside switches to lidar points with labelled 3D boxes (car, pedestrian, cyclist, with confidence scores), and the cabin dims.
- **Sound:** off by default. Two switches turn it on: a normal UI button for accessibility, and the in-car radio. Sounds are ambient road noise, the turn-signal tick, chimes and royalty-free music.
- **Minimal version:** a static page with no animation, no 3D and no JavaScript needed. It has the same content: intro, experience, skills, links and résumé.
- **Mobile:** the same tour in a lighter form: capped resolution, fewer objects, and portrait framing in which the info object fills more of the screen. Weak devices switch to the minimal version on their own.
- **Reduced motion** (`prefers-reduced-motion`): crossfades replace camera moves, and a prompt offers the minimal version.
- All info text is real HTML placed over the 3D scene, not text baked into the 3D image. This keeps it sharp, selectable, readable by screen readers and indexable.

## 7. Easter eggs

- A part glows softly when the pointer hovers over it. On touch screens it glows once, the first time it appears.
- A small **"Found n/10" counter** tracks progress.
- Easter eggs never block the tour. Opening one pauses it.
- **Built** (`src/tour/eggs.ts`), with placeholder text in `eggs` in `src/content/site.ts` until Amber sends her notes. Text in [brackets] shows on the site as it is.
  - The counter shows "Found n/10" and is saved in the browser (localStorage).
  - Keyboard: Tab reveals one button per easter egg in the current ride.
  - A tip caption in ride 1 says that things in the car are clickable.
  - Sound: a speaker button in the control pill. All sound is generated in the browser (road and wind noise, a soft radio tune), so there are no audio files or licences.
- Changes from the table below: each easter egg appears in one ride only. The window rolls down in ride 4 (sea air), and the radio is in ride 3. The sun dial was removed (Amber's call), so there are 10. The dog is in the car waiting ahead at the red light: its head is out of the window, and it wiggles and shows a heart. The pedestrian stops on the far sidewalk after crossing, so the rider, who faces backward, sees her. The seat pocket is a door pocket.

| Easter egg | Ride | What happens |
|---|---|---|
| Window | 1 (and every ride after) | Rolls down; outside sound comes in if sound is on |
| "Pull over" button | 1 | The car politely refuses ("We'll stop at the end of the tour, promise"). Repeated presses show fun facts |
| Waving dog | 1 (at the red light) | The dog in the next car wags its tail when clicked |
| Keychain | 2 | A souvenir from each company |
| Waving pedestrian | 2 (at the crossing) | Waves back |
| Sun dial on the roof | 3 (under the glass roof) | Turns the time of day, for example to show the night version at noon |
| Fogged window | 3 | Draw with the cursor or a finger; the drawing slowly fades |
| Seat pocket | 4 | The book Amber is reading, which ties back to the landing |
| Cup holder | 5 | Amber's favourite drink, next to the lunch |
| Radio | 5 (also usable in every ride) | Turns sound on; shows Amber's favourite songs with streaming links and plays royalty-free music |
| Glovebox | 6 | Hobbies and fun facts |

Passive extras that are not clickable and not counted:
- Vanity licence plates (for example `UW 2027`, `NO DRVR`), a new set each ride.
- Billboards with puns on the next ride's company, which foreshadow it.

## 8. Technical plan

- **Stack:** Astro and TypeScript; Three.js used directly, with no React; Tailwind (UI overlays and the minimal page). GSAP was dropped: the scroll mapping and the timed scenes are small enough to write directly, which saves bundle size. Tone mapping is ACES; no post-processing pass yet.
- **Pages:** `/` is the tour, `/minimal` is the static page. Both read `src/content/site.ts`.
- **Assets:** Blender run headless from Python scripts in `tools/blender/` exports glTF. gltf-transform then compresses it (meshopt geometry, KTX2 or WebP textures). Free CC0 textures and skies (for example Poly Haven).
- **Runtime:**
  - One renderer.
  - The next ride's cabin loads in the background during the current ride.
  - The outside is road segments built in code, with copies of the same tree and building shapes drawn in batches.
  - One timeline value advances at a speed set by the section (landing, ride, reading hold, end). Road events start at set points on it; zooms follow it.
  - All vehicles and people come from one kit, `public/models/kit.glb` (Blender, meshopt). Material names are roles (paint, glass, trim, skin, ...), and the runtime colours each role. Traffic is driverless: pods, single-seaters, shuttles, courier vans, trucks, sidewalk delivery bots.
  - Build the kit: `tools/bpyenv/bin/python tools/blender/kit.py tools/out [--preview]`, then `npx gltf-transform meshopt tools/out/kit.glb public/models/kit.glb`.
  - Debug URL parameters: `?debug` (exposes `window.__tour`), `?ts=N` (time scale), `?lt=N` (landing time), `?hour=N` (time of day).
- **Budgets:** under 3 MB to show the landing and ride 1; under 2 MB for each later ride, loaded in the background. 60 fps on laptops, 30 fps or more on mid-range phones.
- **Checks:** Playwright screenshots at key timeline points on desktop and phone (`?debug&ts=5`); Lighthouse on the minimal page.
- **Hosting:** Vercel preview URL while building. amberyang.me moves to it only after Amber approves.
- **Analytics:** Vercel Web Analytics (no cookies).

## 9. Milestones

1. **M1, first review:**
   - Repo setup, the content file, the minimal page, the landing, and ride 1 at full quality.
   - Rides 2–6 as rough grey shapes (pacing only), and the route bar.
   - Deployed to a Vercel preview.
   - Amber gives her verdict on the look and the pacing.
2. **M2:** rides 2–6 at full quality, with their vehicles, cabins, road events and accessibility features.
3. **M3:** sensor view, receipt ending, sound and radio, easter eggs, licence plates and billboards.
4. **M4:**
   - Phone tuning, performance work and an accessibility check.
   - Switch the domain.

### Built so far (M1)
- `tools/blender/cabin_pod.py` builds the ride 1 cabin with Blender (pip `bpy`) and bakes ambient occlusion. `tools/bpyenv` is a local virtualenv.
- `src/tour/`: `main.ts` (engine), `rides.ts` (ride scripts and events), `world.ts` (path, streamed scenery, traffic), `car.ts` (landing car), `cabins.ts`, `sky.ts`, `geo.ts`.
- A status display in each cabin shows what the car is doing ("Slowing for a red light"). It is the rider-facing interface that supports the pitch.
- Debug URL parameters: `?hour=19.5` sets the time of day; `?lt=6.9` starts the landing at that time.

## 10. Risks

- **Blender in the build environment:** it may not be downloadable through the network rules.
  - Fallback: build the geometry in code and bake the lighting in the browser.
  - Check this first, in M1.
- **Hands and people:** these could look uncanny. The design keeps them minimal (faceless figures, hands only at the frame edge).
- **Scope against usage limits:**
  - Each milestone is useful on its own.
  - Easter eggs and sensor view come after the core tour works.

## 11. Needed from Amber

- [x] Email: amber.yang@uwaterloo.ca.
- [x] Résumé PDF (`public/amber-yang-resume.pdf`); skills come from it.
- [ ] Easter-egg content:
  - Hobbies and fun facts (5–8).
  - Favourite songs with links (3–5).
  - The book you're reading.
  - Your favourite drink.
  - A souvenir idea for each company.
- [ ] Approve the banner text, and later the billboard puns.
- [x] GitHub repo `AmberY17/portfolio_av`.
- [x] Vercel project `portfolio_av`. Branch preview: portfolioav-git-m1-amberyang.vercel.app.
- [ ] Verdict on the M1 preview: look and pacing.

## M2 status (rides 2–6)
- Done: coloured scenery; Blender cabins for rides 2–6 with baked AO (tools/blender/cablib.py + cabins.py); ride 6 outer body for the ending; the billboard as a real sign in the world; ride 4 opens with a look at the wheelchair bay; ride 6's haptic arrival also blinks the cabin lights and pulses the status line.
- Next: check ride 2's ramp moment from the seat, ride 3's lane-change caption, ride 5's hard stop and lunch slide; a mobile pass over all six cabins; then M3.

