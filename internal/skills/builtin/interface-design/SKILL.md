---
name: interface-design
description: Use when creating or restyling anything people look at, such as a website, an app screen, a component or a terminal interface, so that it looks deliberate and works for everyone.
metadata:
  author: Altumptic
---

# Interface design

## Decide before the first line of code

Answer in a few words each, from the subject and not from habit:

- Who uses this, and what is the one thing they came for?
- What does the subject own that nobody else does: a material, a shape, a
  colour, a word? That is where the look comes from.
- What is the one thing people will remember? Spend the effort there and keep
  the rest quiet.

Then fix the tokens: 4 to 6 colours with names, one or two typefaces, a scale
of sizes, a scale of spacing, one or two corner radii. Write them as variables,
and use nothing else. If the project has them already, follow it.

If your plan would suit any other product as well, it is not finished.

## Build

- The main action is obvious without reading. One per screen.
- Group with space first, then with background, and only then with lines.
- Text is left-aligned, under 80 characters a line, 4.5:1 contrast or better.
- Every control has its states: hover, focus, pressed, disabled, busy.
- Every view has its other faces: empty, loading, error, one item, a thousand
  items, a very long name.
- What a person removes disappears at once. If that fails, it comes back with a
  reason.
- Motion shows what changed, in under 300 ms, and respects
  `prefers-reduced-motion`.
- Everything works from the keyboard, with a visible focus.

## Words

Buttons say what happens: "Delete chat", not "OK". An error says what went
wrong and what to do now. No exclamation marks, no "please", no apologies. The
same thing has the same name everywhere.

## Avoid what marks a page as generated

Gradients behind everything, three equal cards with icons, a label in capitals
above each heading, one coloured word in the headline, emoji as icons, a shadow
on every box, invented numbers and reviews.

## Look at it

Take screenshots and really look at them: wide, narrow (390 px), light and
dark, with the longest text. The `blood-browser` skill does that for web pages.
Correct what is misaligned, cut off or loud, then remove one decoration.
