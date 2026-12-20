---
name: architect
description: "Sketch types, signatures, and module structure before code, and show the shapes to the user before anything is built. Use for /architect, 'architect this', 'design this', or non-trivial work where jumping to code would lock in the wrong shape."
---

# Architect

Sketch types, function signatures, class shapes, and module boundaries with `not implemented` bodies and pseudocode, so the user picks a shape before any code is written.

## Start

Open a todolist with one entry per phase before starting.

1. Ground
2. Sketch
3. Agree

## Phase A: Ground the problem

Build a real mental model of every system the new code touches. Run the **how** skill over the relevant subsystems. Naming a file isn't grounding. Produce the architectural explanation `how` prescribes. If the design redefines ownership or layering, also run the **why** skill on the existing shape so the rationale becomes a constraint, not a guess.

Skip Phase A only when the work is genuinely greenfield with no surrounding system to integrate.

## Phase B: Sketch

Draw two structurally different shapes yourself, even when the first looks sufficient: whole-shape alternatives, not point fixes inside one shape. When the obvious way follows an existing pattern and there is no real choice, say so and sketch that one.

For each shape, write the caller's usage first (two or three real call sites), then derive the type sketch from it. Data structures first: trace each main access pattern through the proposed structure.

Screen both shapes against [`references/design-red-flags.md`](references/design-red-flags.md). Assume the next contributor sees only the files it opened, copies the nearest example, and takes the shortest path that compiles. Prefer the design where a change that looks right from one file is right for the whole repo.

Compare the shapes on interface depth. Prefer the design that hides more complexity behind a smaller, simpler public surface, and note where future changes would land in each.

## Phase C: Agree

Show both shapes to the user with `plan_card`, with your recommendation when you have a real one, and wait for their choice. Write each choice as a D-line (Planning guidelines P8). If the user pushes back on the shape, treat that as Phase A evidence: re-ground and sketch again.

## Outputs

The caller's usage is written first and the type sketch derived from it. One file with new types and signatures for small changes. Module map plus type definitions for larger work. The rationale ships alongside, shaped per `references/rationale-template.md`.

## Reasoning effort

In ai_sloth, the step file sets the model and effort; helper agents use the `general-purpose` type with no effort override.
