# Paired architecture maps

Title each panel with the state and what it means for the reader: "Today: ..."
and "Proposed: ...". Compare the same participants and routes so a difference
between panels means a difference in the architecture.

1. **Set the landmarks.** List the endpoints, where they run, and the routes
   the decision affects. Include the return direction if its route or reach
   differs. Use the list to check coverage; it need not appear in the ADR.
2. **Place parts under their owners.** Give the major participants stable
   columns. Group them by the machine, service or ownership boundary that
   matters. Stack a client above the parts it hosts. Draw one card per
   relevant running instance, not per route: two clients running the same
   library still have separate copies. A single service used by both can span
   their columns.
3. **Show the change against those landmarks.** Keep unchanged names and
   positions stable. Show a move at its old and new owner. Label a removal or
   a blocked route when silence could be mistaken for an omission. Give
   arrows a direction; name the action where the route needs explaining.
   Distinguish available, proposed and blocked routes with words or line
   styles, not just color.
4. **Number the decision, not the states.** Put each number on the part or
   interaction its heading explains. If the baseline needs extra notes,
   label them in words rather than starting a second set of decision numbers.

## Example: two clients send exports to a worker

![Only the desktop queue can send exports to the worker today. In the proposal both clients submit to one running queue, which sends work for either client.](paired-architecture-maps.svg)

### 1. Both clients submit to one queue on their computer

- **Keep pending jobs in one service.** Jobs wait in the same queue regardless
  of which client started them.

### 2. Either client can send work to the export worker

- **Send jobs from the shared queue.** It owns the route that previously
  belonged only to the desktop queue.
