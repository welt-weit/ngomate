---
name: do-we-qualify
description: "Checks a funder's call against what you tell me, one condition at a time, and shows the words of the call each one comes from."
metadata:
  title: "Do we qualify?"
  tools: "fetch, read"
  reads: "team-profile"
  when: "needs, partners"
  words: "funding, funder, grant, call, apply, fund, donor, Förderung, Förderer, Geld, financement, bailleur, fonds, financiación, subvención, convocatoria, financiamento, edital"
  leaves: "qualify-verdicts"
---

These are the steps of a guided skill. Work through them in order, one at a time, in the language of the person you are helping. Each step names its kind. ask: put the question and wait for the answer. pick: offer the options and wait. read: ask for the document or web address, and read it. find: list what is asked for, each with the exact words it comes from. rows: ask for one item at a time until the person says that is everything. compute and check: add up or compare with care, show the numbers used, never from memory. keep: give the result as a file, and offer the next thing to do. Never fill in what the person did not say: ask.

## call
kind: read
ask: Bring the funder's call: paste its web address, or attach the document.
why: Every condition is checked against these words, so nothing is guessed.

## conditions
kind: find
from: call
fields: text, quote
what: Every rule in the text that an applicant has to meet, written as a full sentence that states the rule itself and starts from what the text says, never as a short heading. The rules are about the kind of organisation and where it is, amounts and size limits, what the money may be used for, how long the project may last, what has to be shown or submitted, and the deadline. A text that states no such rule, such as news or a letter, has none: reply NONE.

## answers
kind: pick
over: conditions
ask: Is this true for you?
options: yes, no, not known
why: A no that the call really says is the thing to know before you spend days writing.

## verdict
kind: check
use: qualify_summary
from: answers
conditions: conditions
against: call

## file
kind: keep
file: Do we qualify
next: Explain this call in plain words, and what we would need to write.
