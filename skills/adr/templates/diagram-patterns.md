# Choose the picture by what the reader needs to follow

These are illustrative examples, not architectures to copy. They use the
same visual language: a state heading says what is live or proposed, pale
bands group related parts, bordered cards name the jobs, and numbered circles
point to the ADR text. Words carry the meaning even without color.

### Follow the same request before and after

![Two publish paths. Only the old path has a queue. Dotted lines match the finish and publish jobs.](mapped-flow.svg)

Follow the arrows down one column. Look across only to answer "where did that
job go?" A dotted match is not a call. A gap opposite a removed queue shows
that the other side really skips it. With no accepted baseline, use just the
proposed column rather than drawing an empty Today column.

### Compare an intermediate release with the target

![The new size check logs results at launch. Later it decides whether to print, and the current check disappears.](staged-rollout.svg)

Read across the same row to see when responsibility changes hands. Then read
down each stage: could a reader point to the check that can actually stop a
print? The stage names belong in the headings; number the changes, not the
releases.

### Follow the condition that selects an outcome

![A cache hit goes directly to the reply. A miss asks the calendar before returning the time.](branching-flow.svg)

Start at the lookup and take each labeled exit. For parallel work, show which
answers rejoin and what combines them. For a shadow check, end its side route
at a comparison or log; drawing it back into the live decision changes the
meaning. Use two panels only if the decision also needs a baseline comparison.

### Locate a running instance and trace its reach

![Two maps keep the queues on the left and worker on the right. The proposal adds a terminal route without merging the queues.](paired-architecture-maps.svg)

Keep the same landmarks in both full-width panels. Ask the same question in
each: can the terminal queue reach the worker? Two cards using the same code
mean two instances; one card reached by two callers means one instance.
See the [map recipe and matching numbered explanation](paired-architecture-maps.md).

### Show private instances versus one shared service

![Both editors have a private queue today. In the proposal a single queue spans their columns; the vertical arrows show that each editor still gets its own job number back.](instance-stack.svg)

Use a stack inside the ownership map when the question is *how many actually
run?* Put a separate card beneath each client for separate instances, even if
the labels and implementation are identical. Span the client columns only
when one running service handles both. A machine outline names the location
once; it does not imply everything inside shares state.

### Route the lines after placing the cards

1. **Move the cards before adding elbows.** Put the primary sender and
   receiver on the same row or column. Aim at the middle of the facing edge.
   Keep that direct route straight. For a second arrival, use another port;
   take a free gutter rather than running up and over an unrelated card.
2. **Draw the turn at the fork itself.** Follow the incoming line for a
   short distance, then curve away into the branch. Keep the through route
   straight. A rounded stroke on a square T still leaves the parent ambiguous.
   In the booking example the miss starts on the lookup line, *before* the
   bend; a reader tracing it backward arrives at the lookup, not the reply.
   Keep independent crossings separate from real junctions; reroute an
   ambiguous crossing instead of drawing a false connection.
3. **Leave room for the drawing to explain itself.** Reserve a gutter between
   cards for bends, loopbacks, arrowheads and action labels. Put a label beside
   a straight run, clear of the split, tip and card's status pill. Give pill
   text space on both sides. Shorten a label or increase the gap before
   reducing type. Check this in the embedded document, not only at full SVG size.
4. **Show the returns that change the reader's answer.** Draw a return when
   its owner, destination or availability matters. Use two heads only for a
   confirmed two-way connection along the same path; name both actions.
   Give a different return route its own labeled arrow. Leave an incidental
   acknowledgement in the card text when a second line adds no information.

At document width, start at **each arrowhead** and trace it back through every
split without using color or guessing at a crossing. Then follow each labeled
exit forward. Check that a tag or label hasn't covered the curve that
disambiguates the fork. If a relevant card has no visible route, explain its
stopping point or connect it to the part that actually uses it.

### Generate and adapt a drawing

From the installed `adr` skill directory, with Python 3.9 or newer:

```sh
python3 -B scripts/examples.py mapped-flow /tmp/publish.svg
```

Choose `mapped-flow`, `staged-rollout`, `branching-flow`, `paired-architecture-maps`
or `instance-stack`. Supply a new output path in an existing directory.
To make a project drawing, copy [examples.py](../scripts/examples.py) and
[diagram.py](../scripts/diagram.py) together into a working directory. Edit
the matching function's labels, rows, owners and routes, then run it there.
Store the source with the ADR where the repository permits it; regenerate
the SVG rather than maintaining a second drawing by hand.

`columns` places cards, leaves gaps, connects each stage's execution path and
draws only the cross-stage matches you supply. For a non-serial stage, list
its column in `manual_routes` and link the returned cards yourself, as the
rollout example does. Use `Drawing` directly for branches or maps.
`Box.port` gives an edge endpoint;
`link` keeps straight runs straight and rounds bends to fit the available
space. `fork(start, split, straight_end, *branches)` takes one straight
through route and one or more lists of branch waypoints ending at their
destinations. Use `link(..., both=True)` for a two-way connection.
The renderer does not wrap text, route around obstacles or
infer who owns a job. Widen a card, move a bend or split a panel when needed.

Try a new pattern in the project copy first. When another decision can use it,
contribute the smallest reusable layout or primitive to the skill repository
with a synthetic example, its generated SVG and the reader question that
selects it. Keep organization names, private source art, links and project
facts in the project. Run the existing examples and inspect every affected
image at document width before submitting the change for review.
