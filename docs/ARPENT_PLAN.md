# Arpent: the plan

**Written:** 23 December 2026
**Goal:** after a farmer sprays, show where the weeds survived, so a person can deal with them before they set seed.

## Where we really are

| Part | State |
|---|---|
| Website | Works. A shorter, greener version with more 3D is being built. |
| Phone app | Designed in [Figma](https://www.figma.com/design/QKjckaoZmBPOE39TIopfZT). Not built. |
| Software | Works from photo to map in simulation. Never run on a real drone or farm. |
| Drone | Designed on paper. Nothing weighed, built or flown. |
| Solar station | [Designed on paper](SOLAR_STATION.md). |
| Weed detector | **Failed its first real field.** It found 4% of the wild weeds in 800 drone photos of a Utah cornfield (24 Dec 2026). It learned from weeds in pots. A second version, also shown part of that field, finds 84% on the part kept hidden. That proves it can learn wild weeds, not that it works on a new farm. |

The last row decides everything. A better website, app or station cannot make up for a detector that does not work, so
the plan tests that first, and cheaply, before the drone is built.

## The order

### Step 1. Winter: prepare (January to April)

- [ ] Talk to 15 to 20 growers. Ask how they check a field after spraying, what a missed patch costs them, and what
      they would pay.
- [ ] Buy the [first camera kit](STAGE1_BUY_LIST.md), about C$400. No drone yet.
- [ ] Practise training the detector on free, commercially usable photos: ImageWeeds first
      (551 photos, a 4.6 GB download).
- [ ] Find two or three farms with kochia that will let us take photos in summer.
- [ ] Finish the website, then put it online.

**Move on when:** growers describe this problem without being prompted, and at least two farms have said yes.

### Step 2. Early summer: test the idea without building a drone (May to July)

- [ ] Photograph real fields after spraying, from about 10, 14, 20 and 30 m. Hire a certified drone pilot, or borrow
      a drone and hold the right certificate.
- [ ] Walk the same ground and mark every surviving weed. This is the truth we measure against.
- [ ] Label the photos and train on some fields. Test only on fields the detector has never seen.
- [ ] Publish how many weeds it misses at each height.

**Move on when:** on a field it has never seen, it finds most surviving patches from a height that still covers a
useful area. Proposed pass mark, to agree before the test: at least 8 of 10 patches wider than 30 cm.
**If it fails:** fly lower, use a sharper camera, or look only for large patches. Do not build the drone yet.

### Step 3. Late summer: build and weigh the drone (after step 2 passes)

- [ ] Weigh every part and test one motor on a stand.
- [ ] Choose the motors from that result. Today's choice is too weak on a 30 °C day.
- [ ] Build one drone, tap-test an arm for ringing, then make short flights with a certified pilot.
- [ ] Calibrate the camera and turn on weed locations.

### Step 4. Next season: a paid trial

- [ ] Run the full job on two or three farms: fly, get the list, walk to the weeds, check.
- [x] Add the before-and-after comparison, which is the main promise. Built and tested on simulated flights (23 December 2026); not yet tried on two real ones.
- [ ] Build the phone app from the Figma design.
- [ ] Charge for it, even a little. That is the real test.

### Step 5. Later

- [ ] The solar station, once we know how often a farm charges away from power. Test the safe shutdown first: it
      needs only a Raspberry Pi and a lamp.

## Flight height: the first technical question

- A [2026 Montana study](https://doi.org/10.3389/fagro.2026.1817915) mapped a field with kochia from 20 m and missed
  41 to 85% of the weeds, many of them small.
- Our camera matches that study's detail at about **14 m**, not our planned 30 m.
- By our own rule, 30 m shows weeds about 18 cm wide, and 17 m shows 10 cm ones.
- At 17 m, a quarter section takes about five batteries instead of three.

Until step 2 answers this, we promise **patches and large surviving weeds**, never "every weed".

## Website

| Problem | Change |
|---|---|
| Too many tabs: seven, plus contact | Four links: How it works, The drone, Plan a flight, Evidence |
| Mostly navy, so it looks like software | Field green leads. Yellow is for buttons. Red is for weeds only |
| Homepage far too long | About half the length, with one clear next step |
| The 3D drone is hidden on an inside page | It becomes the centrepiece: turn it, open it, read its parts |
| The same warnings on every page | Say it once, clearly, and link to Evidence |
| No people, photos or contact address | Needed from us: a contact email, the team, and later real field photos |

Rules that stay: no invented numbers, quotes or customers; computer images are labelled; it works in French, on a
phone, and with animation switched off.

## Phone app

- Four screens: Today, Flight, Finds and Station.
- Apple's own colours, one job each: blue to tap, green for ready, yellow for solar, orange for look soon, red for act
  now, purple diamond for a weed.
- It shows the flight and never controls it.
- Build it with Expo, so one app serves iPhone and Android and can be made from Windows.

## Drone

Corrected figures are in `mechanical/airframe_spec.py`: 3.54 kg, 2.12 times its weight in lift, about 25 minutes.
In order: weigh it, test a motor, fit stronger motors, try flying at 8 m/s, then seal it against dust and rain.

## Software

Done on this branch: true position errors, no lost photos or reports, a walking list to download to a phone (not yet tried on a real one), and
a before-and-after spray comparison on the map (simulated flights only). Next:

1. Calibrate the camera, then switch on weed locations and close-up scanning by default. The comparison needs this too.
2. Test the radio link by cutting it during a real run.
3. Draw every weed on a large map. It shows the newest 2,000 and says how many there are; the sums use them all.
4. Give the control room a "real data" banner. Today it says "made-up demo data" even when a real station is connected.

## What to get

| When | What | Cost |
|---|---|---|
| Now | CVAT, QGroundControl, ArduPilot simulator, Blender, FreeCAD, Expo and Hailo accounts | Free |
| Step 1 | [Camera kit](STAGE1_BUY_LIST.md): Raspberry Pi 5, Camera Module 3, grey card | about C$400 |
| After step 2 | Hailo AI board | about C$150 |
| Step 3 | Drone parts | C$1,200 to 2,500 |
| Step 4 | Apple developer membership, pilot training | price to check |

Photo collections to try first, all on Hugging Face:

- [ImageWeeds](https://hf.co/datasets/Project-AgML/ImageWeeds_aerial_weed_detection): drone photos that include kochia.
- [USU-Corn-WeedDB](https://hf.co/datasets/Project-AgML/USU-Corn-WeedDB_detection): taken at about 13 m. Confirm the
  original licence first.
- [Canola seedlings](https://hf.co/datasets/InriaXagriscienceFM/rapeseed_canola_canola_seedling_object_detection):
  teaches crop from weed. Confirm the original licence first.

**Do not use** Ultralytics YOLO, or anything marked AGPL or "non-commercial". Keep YOLOX.

## What could sink this

1. The detector cannot see surviving weeds from a useful height. Step 2 finds out before we pay for a drone.
2. Growers like it but will not pay. Step 1 asks them.
3. Satellite maps are good enough for most growers. We must show what they miss: single plants and small patches.
4. Flying rules, insurance or the name "Arpent" cause trouble. Check each with an expert before selling.
