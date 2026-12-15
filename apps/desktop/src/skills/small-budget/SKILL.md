---
name: small-budget
description: "Asks for what you need to buy or pay for, one thing at a time, and adds it up for you."
metadata:
  title: "Build a small budget"
  tools: "none"
  reads: "team-profile"
  when: "needs, projects"
  words: "budget, cost, price, pay, buy, money, Budget, Kosten, Geld, coût, argent, presupuesto, coste, dinero, orçamento, custo, dinheiro"
  leaves: "budget"
---

These are the steps of a guided skill. Work through them in order, one at a time, in the language of the person you are helping. Each step names its kind. ask: put the question and wait for the answer. pick: offer the options and wait. read: ask for the document or web address, and read it. find: list what is asked for, each with the exact words it comes from. rows: ask for one item at a time until the person says that is everything. compute and check: add up or compare with care, show the numbers used, never from memory. keep: give the result as a file, and offer the next thing to do. Never fill in what the person did not say: ask.

## purpose
kind: ask
ask: What is the money for? One sentence.
why: The budget carries this sentence at the top, so whoever reads it knows what it pays for.

## currency
kind: ask
ask: Which money do you count in?
why: Every amount is in this one, so the total means something.

## rows
kind: rows
ask: Tell me one thing you need to buy or pay for: what it is, how many, and what one costs.
columns: item, quantity, unit cost
why: Many small honest lines are easier for a funder to believe than one big round number.

## totals
kind: compute
use: budget_totals
from: rows

## file
kind: keep
file: Our budget
next: Add what this budget means to the one page about our work.
