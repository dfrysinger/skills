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

## Example: two queues send exports to a worker

![Only the desktop queue can reach the export worker today. In the proposal the terminal queue can send exports too. The two queues remain separate.](paired-architecture-maps.svg)

### 1. Both queues use the same sender

- **Send exports from either client.** Each queue runs the sender in its own
  process and keeps its own pending jobs. The second arrow adds a route, not
  another worker.
