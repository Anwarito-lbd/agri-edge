# Solar charging station

**Status:** design on paper. Nothing has been bought, built or tested.
**Date:** 23 December 2026
**Numbers from:** `python mechanical/solar_station.py` (checked by `tests/test_solar_station.py`)
**Must agree with:** [DOCK_INTERFACE.md](DOCK_INTERFACE.md), which owns the signals between station and drone.

## In short

A small trailer with two solar panels, a heated battery box and a separate steel charging cabinet. A person lands
the drone beside it, waits for a green lamp, swaps the drone's battery and flies again.

| | Recommended | Why |
|---|---|---|
| Solar panel | **430 W** (two panels of about 215 W, wired in series) | Four flights a day on 99.5% of days from May to September |
| Station battery | **2.56 kWh** (24 V, 100 Ah, lithium iron phosphate, with a heater) | Carries two or three dull days |
| Drone batteries | **3**, swapped by hand | Four flights done in about 3 hours instead of 8 and a half |
| Tilt | **15 degrees**, facing south | Within 1% of the best angle, and a much smaller sail |

**Read this before building it.** If the farmyard has a wall plug within reach, charging four batteries there the
night before is cheaper, simpler and, for many seasons, cleaner. See [When solar is not worth it](#when-solar-is-not-worth-it).

## How it fits together

```mermaid
flowchart LR
  P[Two panels, 430 W] --> C[Solar controller]
  C --> B[Heated station battery, 24 V 2.56 kWh]
  B --> K[Two-channel charger]
  K --> S[Steel cabinet: drone batteries charge here]
  B --> D[Station controller]
  D -- "status, and 'prepare to shut down'" --> R[Raspberry Pi on the drone]
  R -- "ready: safe to unplug" --> D
  D --> L[Red / green lamp]
  R -- read only --> A[Phone app]
  D -. never connected .-x F[Flight controller]
```

```text
        south
  [ panel ][ panel ]   on the trailer deck, 15 degrees, folds flat
  [battery box] [charger]
  ---------- trailer ----------
        |  5 m or more, nothing taller than the grass
        v
     ( landing mat )           person stands here, upwind
        |
        v
  [steel charging cabinet]     on bare ground, away from trailer, truck and crop
```

## How a day works

1. **Arrive.** Open the panels, look at the forecast wind, check the lamp and the station battery.
2. **Fly.** About 25 minutes in the air by the maker's motor figures, 22 of them surveying.
3. **Land.** The pilot lands on the mat. The station never flies, steers or calls the drone.
4. **Shut down.** The station (or a button on it) asks the drone's computer to finish writing and stop
   (`PREPARE_SHUTDOWN`). The lamp stays **red** until it answers `SHUTDOWN_READY` and holds that for 2 seconds.
   Pulling the battery cuts the computer's power, so **no green lamp, no unplugging**. If there is no answer within
   the 5 and 30 second limits, the station reports `handshake_timeout`, keeps any power on, and asks the person.
5. **Swap.** Fit a full battery, fly again. The used one cools, then goes into the cabinet.
6. **Leave.** Stop charging, take the drone batteries with you, fold the panels.

Four flights is one 160-acre quarter section with a margin: the arithmetic gives 3.0 batteries at 30 m and 5 m/s
before turns and wind.

### One battery or several

Flight 25 min, 5 min to swap, 15 min to cool, and 116 min to charge at the maker's typical 5 A (68 min at its 10 A
limit). Two charging channels.

| Drone batteries | 4th flight lands, 5 A | 4th flight lands, 10 A | Flights that fit in 10 h, 5 A |
|---:|---:|---:|---:|
| 1 | 8.5 h | 6.1 h | 4 |
| 2 | 3.6 h | 2.8 h | 8 |
| **3** | **3.1 h** | 2.3 h | 11 |
| 4 | 1.9 h | 1.9 h | 12 |

Three at the gentle 5 A is the balance. Buy the fourth before buying a bigger panel. "Flights that fit" is about time
only; the 430 W station has the energy for six a day on 94% of days.

## Does the sun really cover it?

We replayed every day from 1 May to 30 September, 2001 to 2025 (3,825 days). A day counts only if the station had
the energy for all four flights, its own needs and its heater.

| Panel | 1.28 kWh battery | 2.56 kWh | 5.12 kWh |
|---:|---:|---:|---:|
| 200 W | 50% | 53% | 56% |
| 300 W | 91.3% | 96.2% | 98.7% |
| **430 W** | 97.6% | **99.5%** | 99.8% |
| 600 W | 99.4% | 99.9% | 100% |
| 860 W | 99.8% | 100% | 100% |

- Each flight takes 178 Wh from the drone's battery and about **208 Wh from the station** after charging losses.
- Four flights need about 830 Wh. The station uses about 120 Wh a day itself, plus 32 Wh of heat on an average day.
- The 430 W panel makes about 1,880 Wh on an average day, so 43% of the sun goes unused. That spare is deliberate.
- Every short day was in September. The worst year (2018) still covered 94% of days.
- If the panel gives 25% less than we think, it still covers 97% of days.

This is **energy only**. It does not count days too windy, wet or smoky to fly. On about 50 of the 153 days the
strongest hourly wind passes 8 m/s, the strongest we have tried in the flight simulator.

The sun figures are satellite estimates over a wide area (NASA POWER), not readings from a field.

## Weather

**Cold.** Charging a lithium battery below 0 °C damages it for good
([Battery University](https://batteryuniversity.com/article/bu-410-charging-at-high-and-low-temperatures)). In an
average season 6 nights fall below 0 °C, 24 below 5 °C and 68 below 10 °C.

The rule: **no charging unless the battery itself, not the air, reads 10 to 45 °C** for a drone battery
([maker's range](https://genstattu.com/ta-p2-25c-10000-6s1p-ec5.html)) or 5 to 50 °C for the station battery
([maker's range](https://www.fisheriessupply.com/product-resources/victron-energy/smartbatteriesdatasheet-pdf)).
Heaters bring the boxes to 10 °C first. A sensor that is broken or unplugged counts as "do not charge".

**Heat.** About 21 days a season reach 30 °C and 3 reach 35 °C. A closed box in the sun gets much hotter. Mount both
boxes in the shade of the panels, paint them white, add a filtered fan, and stop charging at 45 °C.

**Wind.** The panels are 1.95 square metres of sail. If they only stood on the ground at 15 degrees, they would need:

| Gust | Weight to stay put | Same, at 35 degrees |
|---:|---:|---:|
| 40 km/h | 54 kg | 75 kg |
| 60 km/h | 121 kg | 168 kg |
| 80 km/h | 214 kg | 299 kg |
| 115 km/h (highest recorded at [Regina airport](https://parc.ca/saskadapt/extreme-events/wind.html)) | 443 kg | 617 kg |

So weight alone is not the answer. Bolt the panels to the trailer, and **fold and strap them flat before gusts of
60 km/h**, which we estimate happen on about 10 days a season. The force figure is our assumption with a safety factor of 1.5; an engineer must check
the real frame and hitch before anyone relies on it.

**Rain, dust and mud.** The [solar controller](https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/technical-specifications.html)
is only splash-proof at the case and not at its wires, and small chargers are not weatherproof at all. Both go inside
a sealed, filtered box with cable glands underneath. No charging in rain with a door open. Wipe the panels when they
look dusty; we already take off 5% for field dust.

**Contacts.** Version 1 uses a **plug by hand**, one of the two choices in DOCK_INTERFACE.md. Landing on bare
contacts can wait: at 10 A, a dirty joint of 0.05 ohm turns 5 W into heat and loses half a volt, and two contacts
cannot balance the six cells. If contacts come later, they must wipe clean as they close, sit under a cover, and
refuse to charge (`contact_open`) when the voltage lost across them is above 0.2 V.

## Safety rules

1. The station **never** sends anything to the flight controller. There is no wire for it.
2. A person supervises every landing and every charge.
3. **Drone batteries are never charged unattended.** Each holds 222 Wh and can burn. The station's own battery may
   charge alone; it is a calmer chemistry with its own protection.
4. Drone batteries charge in a vented steel cabinet on bare soil or gravel, apart from the trailer, the station
   battery, the truck and any dry crop or stubble. Swollen, dropped or wet ones do not go in.
5. Keep water and an extinguisher in the truck. For a lithium fire: move away, call for help, do not breathe the smoke.
6. A fuse at each battery, a hand switch that cuts the panels, and an emergency stop that ends charging without
   software (`estop`).
7. Power that feeds the drone's computer stays on until the computer says it has shut down.
8. **Propellers:** the blades sweep 0.52 m from the drone's centre, 0.34 m above the pad, well beyond the feet at
   0.26 m. Nothing taller than the mat within 2 m, and the trailer at least 5 m away, because ordinary satellite
   positioning can be metres out. Hands stay off until the propellers stop and the drone is disarmed.

New fault codes to add to the DOCK_INTERFACE.md list when this is built: `too_cold` and `sensor_missing`.

**Theft.** Lock the hitch, bolt the panels with security screws, hide a tracker, and take the drone and its batteries
home every night. A station left alone in a field for weeks should be expected to attract attention.

**Moving it.** The panels, batteries and boxes come to roughly 60 to 80 kg (our estimate), so a small utility trailer carries it. In a
pickup, the panels lie flat over the box and the charging cabinet comes out onto the ground before use. Never charge
drone batteries in the cab or while driving.

## Parts and prices

Prices seen in December 2026, before tax and shipping. Only items where a shop page gave a price have one.

| Part | What to look for | Price seen |
|---|---|---|
| Two 200 to 215 W panels | In series. One big panel is **not** enough: a 430 W panel drops to about 28 V when hot and the battery needs 28.4 V | C$182 each on sale, C$241 regular ([refurbished 200 W](https://ca.renogy.com/open-box-200-watt-12-volt-monocrystalline-solar-panel))* |
| Solar controller | 100 V, 30 A | [C$199](https://modernoutpost.com/product/smartsolar-mppt-100-30-by-victron) |
| Station battery | 24 V 100 Ah, or two 12 V in series, with built-in heater and cold cut-off | C$870 ([one 24 V](https://ca.renogy.com/24v-100ah-core-series-lithium-iron-phosphate-battery))* to C$1,498 ([two 12 V](https://canbat.com/product/heated-12v-100ah-lithium-battery/)) |
| Two-channel charger | Must accept **30 V** in. Common small ones stop at 28 V, below a full station battery ([example](https://rotorvillage.ca/toolkitrc-m6d-dual-smart-charger-500w-25a)) | US$290 to US$300 ([10 to 30 V input](https://www.progressiverc.com/products/icharger-406duo))* |
| Three drone batteries | Six cells, 10 Ah, with built-in protection | [US$228 each](https://genstattu.com/ta-p2-25c-10000-6s1p-ec5.html) |
| Station controller, lamp, sensors, relay | Small microcontroller; reports the DOCK_INTERFACE.md fields | no quote yet |
| Trailer, frame, boxes, steel cabinet, fan, fuses, cable | | no quote yet |

\* Read in a search result, because the shop page would not open for us. Confirm before budgeting.

The battery with built-in protection weighs 1,517 g, 157 g more than the one in the drone's weight budget. That takes
the drone from 2.12 to 2.03 times its weight in thrust, so weigh the choice before ordering three.

## When solar is not worth it

One full day of four flights, charged four ways. The drive to the field is left out because it is the same each time.

| | Fuel or power a day | CO2 a day | Days before the station has repaid its own CO2 |
|---|---:|---:|---:|
| Solar station | none | none in use | |
| Yard plug the night before | 0.92 kWh | 0.6 kg | about **620** |
| Small generator | 1.0 L | 2.3 kg | about 155 |
| Idling truck | 3.4 L | 7.8 kg | about 45 |

Making 430 W of panel and 2.56 kWh of battery releases about 360 kg of CO2, before the trailer, steel and electronics.

- **Not worth it** when the field is near a plug. Four charged batteries weigh 5.4 kg and hold the whole day. At 30
  flying days a season, the station needs about 20 seasons to be cleaner than Saskatchewan's grid.
- **Not worth it** for a few days a year, or in October and later, when the sun fades and the nights freeze.
- **Worth it** when you stay out for days, fly far from power on most days, or would otherwise idle a truck. Against
  a truck it repays its CO2 in under two such seasons.
- **Best of both:** charge at the yard first, and keep the solar station as the second product for remote work.
- **It is not pollution-free.** It makes no fumes or noise in the field, and that is all we should claim.

## Unproven

- Nothing is measured. The charger's losses, the station's own use, the box's heat loss, the extra dust and the wind
  force are all assumptions, marked as such in `FACTS` in `mechanical/solar_station.py`.
- The sun data smooths out local cloud, smoke and hail. No hail check has been done.
- The drone's flight time rests on a motor maker's bench table.
- Electrical code, trailer road rules, insurance and fire rules for charging near crops have not been checked.
- The shutdown handshake has never run on real hardware.

## First cheap tests, in order

1. **Handshake, almost free.** A Raspberry Pi, two wires and a lamp. Ask it to shut down while it is writing
   pictures, 50 times. Pass: the lamp never turns green while a file is open, and no file is damaged.
2. **One battery, one plug-in energy meter.** Charge one drone battery from 20% to full. Write down watt-hours and
   minutes. We predict about 208 Wh into the charger and 116 minutes at 5 A. More than 250 Wh means resizing.
3. **Borrow a panel for two weeks.** Log its output next to the day's sun figure. Pass: within 25% of the model.
4. **A season on the yard plug with four batteries.** Count the days that charging in the field would really have
   helped. If it is fewer than about ten, do not build the station.

## Sources

Sun, air and wind: [NASA POWER](https://power.larc.nasa.gov/), Regina, 2001 to 2025; a small copy is in
`mechanical/data/`. Panel: [430 W datasheet](https://cdn.enfsolar.com/z/pp/2025/6/6ugaa9z392h3s2/63dd57dbaa1467dede76e46f-mono-n-topcon-410-430w-full-black.pdf).
System losses: [PVWatts default, 14%](https://www.osti.gov/servlets/purl/1661115).
Splitting direct from scattered light: [Erbs, Klein and Duffie](https://rdrr.io/cran/solaR/src/R/corrFdKt.R).
Generator: [Honda EU2200i](https://hondanews.com/en-US/power-equipment/releases/release-60f8b86b82a14607a3e13e208c572efc-honda-eu2200i-super-quiet-series-generator-technical-specifications).
Idling and fuel CO2: [Natural Resources Canada](https://oee.nrcan.gc.ca/transportation/idling/facts.cfm).
Grid CO2: [Canada Energy Regulator](https://neb-one.gc.ca/en/data-analysis/energy-markets/province-territory-energy-profiles/saskatchewan.html).
CO2 of making [panels](https://par.nsf.gov/servlets/purl/10586461) and [batteries](https://pmc.ncbi.nlm.nih.gov/articles/PMC11603021/).
