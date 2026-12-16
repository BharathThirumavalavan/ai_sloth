# Research: charts and animation in HTML artifacts

> Tags: where this file says `estimate` or `illustrative`, use the standard's tags instead (`/home/bharath/.claude/readable/standard.md`): an estimate is `inferred` and shows its sum; an invented number is `illustrative`. The standard wins on any clash.

Researcher: charts and animation. Scope: (1) which chart answers which question and how to make it readable,
(2) when and how to animate a mechanism (bugs, incidents, complex concepts) with interactive learning.
Target: single-file HTML artifacts, inline SVG/CSS/JS, light and dark, scripts only from cdnjs/jsdelivr/unpkg
with pinned versions. Colour, palettes, mark specs, tooltips and table views are owned by the installed
**`dataviz`** skill; this file points to it and adds only what it lacks. Diagram mechanics (viewBox,
`currentColor`, figure + caption, `role="img"`) are owned by **`artifact-diagramming`**.

## 0. Evidence this rests on

| Finding | Source | What it decides here |
|---|---|---|
| People judge quantities most accurately by **position on a common scale**, then position on unaligned scales, then length, direction/angle, then area, then volume/curvature, then shading/colour saturation | Cleveland & McGill, "Graphical Perception…", *JASA* 79(387), 1984 | Bars and dots on one axis beat pies, bubbles and colour scales for any "how much" question |
| The position-vs-length-vs-angle ordering replicated with crowd workers; rectangle-area judgements are worse than position | Heer & Bostock, "Crowdsourcing Graphical Perception", CHI 2010, doi 10.1145/1753326.1753357 | The ranking is not a 1984 artefact; treemaps/bubbles only when hierarchy matters more than exact size |
| Maximise data-ink, erase chartjunk; small multiples compare by position; the "lie factor" (effect in graphic / effect in data) should be 1 | Tufte, *The Visual Display of Quantitative Information* (1983; 2nd ed. 2001) | Recessive grid, no 3-D, bars from zero, one frame repeated instead of overloaded charts |
| Truncating the y-axis inflates perceived effect size across chart types, even when the truncation is visibly flagged | Correll, Bertini & Franconeri, "Truncating the Y-Axis: Threat or Menace?", CHI 2020 | Bars start at zero, always; a line may not, but the axis start is labelled and the choice is deliberate |
| Data-legend incompatibility costs response time and gaze transitions once a graph is non-trivial; direct labels clutter dense graphs | Huestegge & Philipp, *Attention, Perception & Psychophysics* 2011, doi 10.3758/s13414-011-0155-1 | Label lines at their ends; fall back to legend/small multiples when labels collide (dataviz already says how) |
| Titles and supporting text that state the message improve recall and understanding of a chart | Borkin et al., "Beyond Memorability", *IEEE TVCG* 22(1), 2016 | Title = the finding, plus one annotation on the mark that proves it |
| Sorted dot plots read faster than unsorted bars | Cleveland, *The Elements of Graphing Data* (1985) (dot charts ordered by value) | Nominal categories sorted by value; ordered ones (time, pipeline step) keep their order |
| **Congruence**: a graphic's form should match the concept. **Apprehension**: animations are often too fast or complex to perceive, and "many continuous events are conceived of as sequences of discrete steps". "Judicious use of interactivity may overcome both these disadvantages." Many reported animation wins came from extra information or interactivity, not motion | Tversky, Morrison & Bétrancourt, "Animation: can it facilitate?", *IJHCS* 57(4), 2002, doi 10.1006/ijhc.2002.1017 | Animate in **discrete steps** of the causal chain, with stop/step/replay; never a fast continuous tween as the only view |
| Animated trend displays were slower than static ones; small multiples were the most accurate | Robertson, Fernandez, Fisher, Lee & Stasko, "Effectiveness of Animation in Trend Visualization", *IEEE TVCG* 14(6), 2008 | For **analysing data** (comparing trends), use small multiples, not a play button |
| Animated transitions between chart states can improve graphical perception; staging complex transitions is recommended | Heer & Robertson, "Animated Transitions in Statistical Data Graphics", *IEEE TVCG* 13(6), 2007 | A short transition is fine when a chart changes (filter, slider); keep it simple and skippable |
| Meta-analysis: medium overall advantage of instructional animation over static pictures; larger for representational animations (d = 0.40) | Höffler & Leutner, *Learning and Instruction* 17(6), 2007 | Animation is worth it when the motion **is** the content (memory filling, a queue growing), never decoration |
| Meta-analysis (140 comparisons): small overall benefit, g = 0.226; larger when system-paced (g = 0.309) or with narration | Berney & Bétrancourt, "Does animation enhance learning?", *Computers & Education* 101, 2016 | Offer **both** a Play (system pace) and Step (learner pace); neither alone |
| Re-analysis: animations are considerably more effective than static pictures when the specifics of a change must be learned | Ploetzner et al., *Instructional Science* 2021, doi 10.1007/s11251-021-09541-w | Animate the change the reader must understand (how fast it grows, when it crosses), not the whole system |
| Learners given pause/replay controls set their own pace on hard parts and learned knot-tying faster | Schwan & Riempp, *Learning and Instruction* 14, 2004 | Controls are not optional chrome; they are the learning mechanism |
| Segmenting (learner-paced segments), pre-training (key concepts first), signalling (cues that show the organisation) | Mayer, *Cambridge Handbook of Multimedia Learning* (2nd ed. 2014; 3rd ed. 2021, with Fiorella) | Frames = segments with a caption each; fundamentals-first is pre-training; highlight the one element that changed |
| Predicting data before seeing it, then seeing the gap, improves recall and comprehension | Kim, Reinecke & Hullman, "Explaining the Gap", CHI 2017 (best paper) | "Predict then reveal" steps |
| Making predictions with static graphics gave the same benefit as watching algorithm animations | Byrne, Catrambone & Stasko (1999), as reported by Tversky et al. 2002 | Prediction is a cheap substitute when an animation is not worth building |
| Explorable explanations: a reactive document that guides attention to particular phenomena in a simulation | Victor, "Explorable Explanations", 10 Mar 2011 (worrydream.com) | Sliders that change a parameter and show the effect live, with the text pointing at what to notice |
| Motion that starts automatically, lasts > 5 s and runs beside other content needs pause/stop/hide (Level A); animation triggered by interaction can be disabled unless essential (AAA) | WCAG 2.2 SC 2.2.2 and 2.3.3 (w3.org/WAI/WCAG22/Understanding) | Never autoplay; when it plays it can be paused; reduced-motion users get instant steps |
| Content shown on hover or focus must be dismissible, hoverable and persistent | WCAG 2.2 SC 1.4.13 | Nothing that only hover reveals; captions carry the meaning |

## Part 1. Chart readability

### 1.1 Chooser: question → chart → when not to use it

Decide the question first, the chart second, colour last (dataviz procedure step 1). "Not a chart" answers
(stat tile, meter, segmented bar, table) are in `dataviz/references/choosing-a-form.md`; this table adds the
questions that come up in bug and incident reports.

| The reader's question | Chart | When not to use it (use instead) |
|---|---|---|
| How big is each item compared with the others? | Horizontal bars from zero, **sorted by value**, or a sorted dot plot | > ~15 items (top 10 + "Other", or a table). Values with a meaningful order (use that order) |
| How did one number change over time? | Line; mark the event (deploy, fix) on it | < 4 points (print the numbers or a dumbbell). Irregular sampling (dots on a time axis, not a joined line) |
| Did it cross a limit, and when? | Line plus a labelled limit line (cap, SLA); annotate the crossing | Two quantities with different units: never a second axis, two stacked charts sharing the x-axis |
| Before vs after, per item | Dumbbell (two dots joined) or slope chart; one row per item | One item only (a stat tile with delta). > ~12 items (sort by change, show top movers) |
| How are values spread; is there a tail? (latency, payload size) | Histogram, or strip/box plot; for latency, p50/p95/p99 lines over time | Showing only the mean as a bar: it hides the tail the incident is about |
| Several series over time | **Small multiples**: one panel per series, same axes, same order | ≤ 3 well-separated lines (one chart, direct-labelled). Animated "play over time" for analysis (Robertson 2008) |
| Is A related to B? | Scatter, one dot per item, x = cause, y = effect | < ~10 points (a table). Time hidden in the data (connected scatter, or two lines) |
| Which stage loses the most? (pipeline, funnel) | Horizontal bars **in stage order**, the loss labelled per stage | Sorting by value: it breaks the pipeline the reader knows |
| When did things happen and overlap? (requests, retries, jobs) | Timeline / swimlane: one lane per actor, bars for spans, ticks for events | Durations do not matter (a numbered list of events) |
| Where is the hot spot across two categories? (hour × day, tenant × endpoint) | Heatmap, one hue light→dark, values in a table twin | The reader needs exact values (table). > 7 colour classes (dataviz anti-pattern) |
| What share of the whole? | Ranked bars or segmented bar (dataviz "Part-to-whole") | Pie or donut for close values |
| Did each check pass, per environment? | Grid of symbols (see `research/visualization.md` §1) | Any chart: it is categorical status, not quantity |

### 1.2 Readability rules (add to dataviz, do not repeat it)

| Rule | Why (source) | In practice |
|---|---|---|
| Use the highest encoding on the ranking that fits | Cleveland & McGill 1984; Heer & Bostock 2010 | Position > length > angle > area > colour. A pie answers "about half?"; bars answer "which is bigger?" |
| Bars start at zero | Bar length is the value; truncation inflates effects (Correll 2020); lie factor 1 (Tufte) | Zero baseline, no broken axis. If small differences matter, plot the **difference** or switch to dots |
| Lines may start above zero, labelled | A line encodes slope and position, not length | Print the axis start; if the story is "it doubled", start at zero anyway |
| Sort nominal bars by value; keep ordinal order | Cleveland 1985 dot charts | Sort descending top-to-bottom; time, severity and pipeline stage keep their natural order |
| Title states the finding, not the topic | Borkin 2016 | "Memory hit the 1 GB cap 4 minutes into the run", not "Memory usage" |
| Annotate the one point that proves the title | Borkin 2016; Mayer signalling | One callout on the mark (the crossing, the spike, the fix date): short label + thin leader line. One per chart, two at most |
| Direct labels at line ends, legend as fallback | Huestegge & Philipp 2011 | dataviz marks-and-anatomy: legend always for ≥ 2 series; end labels for ≤ 4; small multiples past that |
| Small multiples over overloaded charts | Tufte; Robertson 2008 | Same scale and same panel order in every panel; say "shared y-axis" in the caption |
| Units in the axis title or tick, once | Reader load | "Memory (MB)", ticks 0 / 500 / 1,000; never a unit on every tick |
| Mark the event lines (deploy, fix, incident start) | Annotation as signalling | Vertical hairline + label at top: "fix deployed 14:02" |
| Tag provenance on every chart | method.md §4 | Caption ends with `measured` (run, date, source), `estimate` (formula) or `illustrative` (shape only, invented numbers) |
| One chart, one question | Mayer coherence | If the caption needs "and", split the chart |

### 1.3 Annotated chart skeleton (inline SVG, colours via page tokens)

```html
<figure>
  <svg viewBox="0 0 640 220" role="img" aria-label="Memory rises slowly, then spikes past the 1 GB cap at minute 4 and the process is killed">
    <line class="axis" x1="50" y1="180" x2="610" y2="180"/>            <!-- x axis -->
    <line class="cap" x1="50" y1="48" x2="610" y2="48"/>               <!-- the limit -->
    <text class="small" x="606" y="42" text-anchor="end">cap 1 GB</text>
    <polyline class="curve" points="50,165 190,152 330,140 450,132 494,48"/>
    <circle class="fill-danger" cx="494" cy="48" r="5"/>               <!-- the one annotated point -->
    <line class="wire-muted" x1="494" y1="48" x2="520" y2="70"/>
    <text class="small" x="524" y="74">killed at minute 4</text>
  </svg>
  <figcaption>Memory hit the cap 4 minutes in. <span class="tag measured">measured</span> run RUN_ID, DATE, 1 GB container.</figcaption>
</figure>
```

## Part 2. Animation and interactive learning

### 2.1 Animate or not

Animate when the **change itself** is the lesson (Ploetzner 2021) and the reader must see order or rate:
something fills, piles up, races or crosses a line. Do not animate to decorate, to analyse data, or when one
static picture with arrows shows the path (Tversky 2002).

| Situation | Use | Why |
|---|---|---|
| A level rises until it crosses a limit (memory → OOM kill, disk full, connection pool exhausted) | **Animated steps** + cap slider | Rate and crossing are the story; the slider shows the cap is not the cause |
| Arrivals outpace service (queue backing up, consumer lag) | **Animated steps** + arrival-rate / workers sliders | The non-linear pile-up when arrival > service is hard to believe from prose |
| Failures multiply (retry storm, thundering herd) | **Animated steps** + backoff / jitter / max-retries controls | Readers underestimate multiplication; watching 1 → 3 → 9 lands it |
| Two actors interleave (race between two requests, lost update) | **Step-only** swimlane, no Play; "predict which write wins" | Discrete events, order is everything (Tversky: discrete steps) |
| Comparing trends across series or periods | **Static small multiples** | Animation was slower and less accurate (Robertson 2008) |
| A flow through components (request path, data pipeline) | **One static diagram** with labelled arrows | A single diagram shows a path (Tversky 2002) |
| Before vs after a fix | **Side-by-side static**, optionally the same animation run twice with a toggle | Comparison needs both visible at once |
| A single number moved | **Stat tile** with delta | Nothing to animate |

Rule of thumb: if you cannot name each frame as a step in the causal chain, it is not an animation, it is decoration.

### 2.2 The control pattern

Every animation ships with these controls. Use native `<button>`, `<input type="range">` and `<select>`:
they are keyboard-operable and announced by screen readers for free.

| Control | Element | Behaviour | Keys (native) |
|---|---|---|---|
| Play / Pause | `<button>` whose text toggles | Steps at the chosen speed; stops itself on the last frame; Play at the end restarts from frame 1 | Enter, Space |
| Step back / forward | two `<button>`s with `aria-label` | Pause, then move one frame | Enter, Space |
| Scrubber | `<input type="range" min=0 max=N-1>` with `aria-label="Step"` | Pause, jump to any frame | Arrows, Home, End, PageUp/Down |
| Speed | `<select>` Slow / Normal / Fast (1000 / 500 / 250 ms per frame) | Changes pace while playing | Arrows |
| Reset | `<button>` | Pause and show the **final frame**: the readable static summary | Enter, Space |
| Parameter slider (optional) | `<input type="range">` + `<output>` | Rebuild the frames from the new value, show the new final frame | Arrows |

States the page must have:

| State | What the reader sees |
|---|---|
| On load, no JS, print, screenshot, reduced motion | The **final frame**: whole curve, the crossing annotated, caption with the conclusion. A reader who never presses Play loses nothing. |
| Playing | Frame k of N; the element that changed this step is highlighted (signalling); caption names the step |
| Paused or stepping | Same, and the caption is announced by screen readers (`aria-live="polite"`, switched off while playing so it does not chatter) |

### 2.3 Accessibility rules

| Rule | Source | How |
|---|---|---|
| Never autoplay | WCAG 2.2.2 | The page starts on the final frame; motion starts only on Play |
| Honour reduced motion | WCAG 2.3.3; `prefers-reduced-motion` media query | Put every CSS transition inside `@media (prefers-reduced-motion: no-preference)`; with `reduce`, frames swap instantly. Play still works: the user asked for it, and each frame is a discrete step |
| Pause is always reachable | WCAG 2.2.2 | Play button becomes Pause; scrubber and step also pause |
| Keyboard for every control | WCAG 2.1.1 | Native elements only; visible `:focus-visible` ring; no div-buttons |
| Nothing only hover reveals | WCAG 1.4.13 | Captions and on-chart labels carry the meaning; tooltips (if any) repeat it, per dataviz `interaction.md` |
| Text alternative | WCAG 1.1.1 | SVG `role="img"` + `aria-labelledby` pointing at the caption, which states the current frame |
| No flashing | WCAG 2.3.1 | No more than 3 flashes per second; highlight by colour/weight, not blinking |
| Not colour alone | WCAG 1.4.1 | The killed state gets a marker shape and the word "killed", not only red |
| Light and dark | dataviz palette | SVG uses CSS classes bound to page tokens; never hex inside the SVG |

### 2.4 Predict then reveal, and live parameters

Prediction makes the reader commit before seeing (Kim et al. 2017); it can replace an animation altogether
(Byrne et al. 1999). Sliders turn the figure into an explorable explanation (Victor 2011).

| Pattern | Markup | Example (PLA-2074 style) |
|---|---|---|
| Predict then reveal | A question, 2–4 radio choices, a "Reveal" button; the figure stays on frame 0 until Reveal, then plays; the answer explains each wrong choice in one line | "Doubling the memory cap from 1 GB to 2 GB would: (a) fix it, (b) delay the crash, (c) change nothing." Reveal: the run survives longer and dies later, because the copying grows with the square of run length |
| Parameter slider | `<input type=range>` + `<output>`; on `input`, rebuild frames, render the final frame; caption states the outcome in words | Memory cap 400–1600 MB: the crash moment moves but does not vanish. Batch size 1–50: peak memory falls as batches shrink |
| Before/after toggle | Two radio buttons "Before fix" / "After fix" feeding the same frame builder | Same run, trimmed on arrival: the line stays flat under the cap |
| Draw your guess | Reader drags a point on the chart before the real line is drawn (Kim 2017 used drawn predictions) | "Where do you think memory is at minute 4?" then the real curve and the gap |

Limits: one slider per figure (two at most), each with a sensible range and the real value marked
("1 GB = staging"). Keep the explanation in the text beside it, pointing at what to notice (Victor).

### 2.5 Keeping animated numbers honest

| Rule | How |
|---|---|
| Every animation says whether its numbers are measured or invented | A tag beside the controls: `measured` (frames are recorded samples; name run and date), `estimate` (frames from a formula on stated assumptions; show the formula), `illustrative` (shape only; numbers invented to show the mechanism) |
| Sliders are always `estimate` or `illustrative` | A slider runs a model, never a recorded run; say "model, not a measurement" next to it |
| Measured and modelled never share one line unmarked | Measured as solid line + dots at sample points; modelled as a thinner line, labelled "model" |
| Axis scale fixed across frames and slider values | The y-range never rescales mid-animation; a rescale hides growth (lie factor) |
| Time compression is stated | "1 step = about 10 s of the run" in the caption |
| The final frame matches the measured outcome | If the real run died at 1 GB at minute 4, the default slider position reproduces that |
| No easing that implies data | Interpolating between two samples invents values; step between frames or draw the samples |

### 2.6 Storyboards for common incident mechanisms

Each frame = one caption sentence. The final frame is the summary a reader can screenshot.

| Mechanism | Frames (captions) | Control to add | Final frame shows |
|---|---|---|---|
| Memory → OOM kill | 1 runs start, memory low · 2–6 each chunk is kept, slow rise · 7 one run assembles its result, copies pile up · 8 crosses the cap · 9 kernel kills the process, every run stops | Cap slider; before/after toggle | Whole curve, cap line, "killed" marker, the fix's flat curve beside it |
| Queue backing up | 1 arrivals = service, queue flat · 2 traffic spike, arrivals > service · 3–6 queue grows each tick by (arrival − service) · 7 wait time crosses timeout · 8 timeouts trigger retries, queue grows faster | Arrival rate, worker count | Queue length over time, timeout line, the tick where it crossed |
| Retries piling up | 1 one call fails · 2 three callers retry at once · 3 each retry fails, retries multiply · 4 load is a multiple of real traffic · 5 with backoff + jitter, retries spread out | Max retries, backoff on/off, jitter on/off | Two lines: load without and with backoff |
| Race between two requests | 1 A reads value 5 · 2 B reads value 5 · 3 A writes 6 · 4 B writes 6 (A's update lost) · 5 with a lock/version check B retries and writes 7 | Step only; "predict the final value" before step 4; B's delay slider shows which interleavings lose | Swimlane with both orders and the lost update marked |

### 2.7 Minimal pattern (dependency-free, ~60 lines of script)

Copy, then replace `build()` with the mechanism's model and the SVG with its picture. The page CSS supplies
`.axis .cap .curve .fill-danger .small` from tokens (see `example-pla-2074.html`).

```html
<figure class="anim" id="oom">
  <svg viewBox="0 0 640 220" role="img" aria-labelledby="oom-caption">
    <line class="axis" x1="50" y1="180" x2="610" y2="180"/>
    <line class="cap" id="oom-capline" x1="50" x2="610"/>
    <text class="small" id="oom-caplabel" x="606" text-anchor="end"></text>
    <polyline class="curve" id="oom-line" fill="none"/>
    <circle class="fill-danger" id="oom-dot" r="6"/>
  </svg>
  <figcaption id="oom-caption" aria-live="polite"></figcaption>
  <div class="controls">
    <button data-act="back" aria-label="Step back">&#9664;</button>
    <button data-act="play">Play</button>
    <button data-act="fwd" aria-label="Step forward">&#9654;</button>
    <input type="range" data-act="seek" min="0" value="0" aria-label="Step">
    <select data-act="speed" aria-label="Speed"><option value="1000">Slow</option><option value="500" selected>Normal</option><option value="250">Fast</option></select>
    <button data-act="reset">Reset</button>
    <label>Memory cap <input type="range" data-act="cap" min="400" max="1600" step="100" value="1000"> <output>1000</output> MB</label>
  </div>
  <p class="small"><span class="tag estimate">illustrative</span> Model, not a measurement: numbers invented to show the shape. 1 step = about 10 s.</p>
</figure>
<style>
  @media (prefers-reduced-motion: no-preference) { #oom-line, #oom-dot { transition: all .25s; } }
</style>
<script>
(() => {
  const root = document.getElementById('oom');
  const $ = (sel) => root.querySelector(sel);
  const ctl = (act) => root.querySelector(`[data-act="${act}"]`);
  const X = (k) => 50 + k * 20, Y = (mb) => 180 - mb * 0.1; // fixed scale: 0..1600 MB, never rescales
  let frames = [], i = 0, timer = null;

  // Illustrative model: ten runs hold chunks (slow rise), then one run's assembly burst.
  function build(cap) {
    frames = [];
    for (let t = 0, mb = 200; t < 28; t++) {
      mb += t < 20 ? 25 : 90;
      const killed = mb >= cap;
      const note = killed ? `Killed: needed ${mb} MB, cap is ${cap} MB. Every run in the process stops.`
        : t < 20 ? `Ten runs keep their chunks: ${mb} MB, slow rise.`
        : `One run assembles its result; copies pile up: ${mb} MB.`;
      frames.push({ mb: Math.min(mb, cap), killed, note });
      if (killed) return;
    }
    frames[frames.length - 1].note += ` Survived under a ${cap} MB cap.`;
  }

  function render(n) {
    i = Math.max(0, Math.min(n, frames.length - 1));
    const f = frames[i], cap = +ctl('cap').value;
    $('#oom-line').setAttribute('points', frames.slice(0, i + 1).map((g, k) => `${X(k)},${Y(g.mb)}`).join(' '));
    $('#oom-capline').setAttribute('y1', Y(cap));
    $('#oom-capline').setAttribute('y2', Y(cap));
    $('#oom-caplabel').setAttribute('y', Y(cap) - 6);
    $('#oom-caplabel').textContent = `cap ${cap} MB`;
    $('#oom-dot').setAttribute('cx', X(i));
    $('#oom-dot').setAttribute('cy', Y(f.mb));
    $('#oom-dot').style.display = f.killed ? '' : 'none';
    $('#oom-caption').setAttribute('aria-live', timer ? 'off' : 'polite'); // no chatter while playing
    $('#oom-caption').textContent = `Step ${i + 1} of ${frames.length}. ${f.note}`;
    ctl('seek').max = frames.length - 1;
    ctl('seek').value = i;
    ctl('play').textContent = timer ? 'Pause' : 'Play';
  }

  const stop = () => { clearInterval(timer); timer = null; };
  function play() {
    if (i === frames.length - 1) i = -1; // Play at the end restarts
    timer = setInterval(() => { if (i >= frames.length - 2) stop(); render(i + 1); }, +ctl('speed').value);
    render(i + 1);
  }

  ctl('play').onclick = () => { if (timer) { stop(); render(i); } else play(); };
  ctl('back').onclick = () => { stop(); render(i - 1); };
  ctl('fwd').onclick = () => { stop(); render(i + 1); };
  ctl('seek').oninput = (e) => { stop(); render(+e.target.value); };
  ctl('speed').onchange = () => { if (timer) { stop(); play(); } };
  ctl('reset').onclick = () => { stop(); render(frames.length - 1); };
  ctl('cap').oninput = (e) => { stop(); root.querySelector('output').value = e.target.value; build(+e.target.value); render(frames.length - 1); };

  build(+ctl('cap').value);
  render(frames.length - 1); // load on the readable final frame
})();
</script>
```

What the pattern guarantees: no autoplay; final frame on load and on Reset; every control native and
keyboard-operable; caption announced only when paused; transitions only without reduced motion; fixed
scale; the slider rebuilds frames from a model labelled illustrative. Checked: the script part passes
`node --check`, and a stubbed-DOM run of `build()` gives a kill at 1000 MB and survival at 1600 MB.

Variants:

| Need | Change |
|---|---|
| Swimlane race (step only) | Drop Play/Speed; frames hold `{lane, event, value}`; render draws events up to frame i |
| Before/after toggle | `build(cap, fixed)`; when fixed, chunks are trimmed (smaller increment); two radio inputs call build |
| Predict then reveal | Render frame 0 on load and disable controls until a radio is chosen and Reveal pressed; then `play()` |
| Measured data | `frames = samples.map(...)` from the recorded run; tag `measured`; no slider on the same line |
| A library is truly needed (many points, zoom) | Pin an exact version from cdnjs/jsdelivr/unpkg (for example `d3@7.9.0`); keep the same frames + render + controls shape |

### 2.8 Checklist before shipping an animated figure

| Check | Pass when |
|---|---|
| Earns its place | Each frame is a named step in the causal chain; a static figure would hide the rate or order |
| Final frame | Load, Reset, print and screenshot all show the full story with the key point annotated |
| Controls | Play/Pause, step both ways, scrubber, speed, Reset; all reachable by Tab, all labelled |
| Motion | No autoplay; reduced-motion gives instant frames; nothing flashes |
| Meaning | Caption per frame; no hover-only content; not colour alone |
| Honesty | `measured` / `estimate` / `illustrative` tag beside the controls; fixed axis; time compression stated |
| Script | `node --check` passes; no console errors; only pinned CDN scripts if any |
| Themes | Looked at in light and dark at 400 px and 720 px |

### 2.9 Proposed replacement for the method.md graphics rule

`fundamentals-report/references/method.md` §3 currently ends "No animation and nothing that depends on hover."
Proposed text (for the skill writer to apply; this research edits no other file):

> Nothing depends on hover. Animate only a mechanism whose rate or order is the lesson (a level crossing a
> cap, a queue growing, retries multiplying, two requests interleaving), in discrete captioned steps, using
> the control pattern in `readable/research/charts-and-animation.md` §2.2: no autoplay, Play/Pause, step,
> scrubber, speed, Reset to a readable final frame, reduced motion honoured, every control keyboard-operable,
> and a `measured`/`estimate`/`illustrative` tag beside the controls. Prefer one predict-then-reveal question
> or one parameter slider per figure. Run `node --check` on the script.

## Sources

- Cleveland, W. S. & McGill, R. (1984). Graphical Perception. *JASA* 79(387). https://vis.pku.edu.cn/course/visclass_f25/material/Graphical_perception.pdf
- Heer, J. & Bostock, M. (2010). Crowdsourcing Graphical Perception. CHI. https://idl.uw.edu/papers/crowdsourcing-graphical-perception
- Tufte, E. R. (1983/2001). *The Visual Display of Quantitative Information*. Graphics Press.
- Cleveland, W. S. (1985). *The Elements of Graphing Data*. Wadsworth.
- Correll, M., Bertini, E. & Franconeri, S. (2020). Truncating the Y-Axis: Threat or Menace? CHI. https://www.tableau.com/research/publications/truncating-y-axis-threat-or-menace
- Huestegge, L. & Philipp, A. M. (2011). *Attention, Perception & Psychophysics*. https://link.springer.com/article/10.3758/s13414-011-0155-1
- Borkin, M. A. et al. (2016). Beyond Memorability. *IEEE TVCG* 22(1). https://vcg.seas.harvard.edu/publications/20150101-beyond-memorability-visualization-recognition-and-recall
- Tversky, B., Morrison, J. B. & Bétrancourt, M. (2002). Animation: can it facilitate? *IJHCS* 57(4). https://hci.stanford.edu/courses/cs448b/papers/Tversky_AnimationFacilitate_IJHCS02.pdf
- Robertson, G. et al. (2008). Effectiveness of Animation in Trend Visualization. *IEEE TVCG* 14(6). https://faculty.cc.gatech.edu/~stasko/papers/infovis08-anim.pdf
- Heer, J. & Robertson, G. (2007). Animated Transitions in Statistical Data Graphics. *IEEE TVCG* 13(6). https://idl.uw.edu/papers/animated-transitions
- Höffler, T. N. & Leutner, D. (2007). Instructional animation versus static pictures: A meta-analysis. *Learning and Instruction* 17(6). https://www.leibniz-ipn.de/en/research/publications/instructional-animation-versus-static-pictures-a-meta-analysis
- Berney, S. & Bétrancourt, M. (2016). Does animation enhance learning? A meta-analysis. *Computers & Education* 101. https://archive-ouverte.unige.ch/unige:92234
- Ploetzner, R. et al. (2021). *Instructional Science*. https://link.springer.com/article/10.1007/s11251-021-09541-w
- Schwan, S. & Riempp, R. (2004). The cognitive benefits of interactive videos: learning to tie nautical knots. *Learning and Instruction* 14.
- Mayer, R. E. (ed.) (2014; 3rd ed. with Fiorella 2021). *Cambridge Handbook of Multimedia Learning*. https://www.cambridge.org/core/books/cambridge-handbook-of-multimedia-learning/principles-for-managing-essential-processing-in-multimedia-learning/A9E77D0172F905AC957689D1771E2888
- Kim, Y.-S., Reinecke, K. & Hullman, J. (2017). Explaining the Gap. CHI. https://idl.uw.edu/papers/explaining-the-gap
- Victor, B. (2011). Explorable Explanations. https://worrydream.com/ExplorableExplanations/
- W3C. WCAG 2.2 Understanding 2.2.2, 2.3.3, 1.4.13. https://www.w3.org/WAI/WCAG22/Understanding/
