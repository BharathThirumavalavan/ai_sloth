# Planning guidelines

How plans and approach cards are written in every task. A line that ends in a `check:` tag is checked by machine when
the card is issued; a card that breaks one is refused. Two models also read each plan and approach card against these
guidelines, and their notes show on the card before you approve it.

- P1 Every step says how it is tested: case, input and expected result. The approach card's form always checks this.
- P2 No step touches a file outside the task's repositories. The approach card's form always checks this.
- P3 Effort and blast radius each carry a reason: effort as "S, M or L: why", blast radius as "who: what". `check: effort-reason`
- P4 Each step is small enough to check on its own.
