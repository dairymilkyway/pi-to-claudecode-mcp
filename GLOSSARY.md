# Pi companion bridge

Claude Code stays in charge of the coding task while Pi handles a delegated portion of it in a visible, interactive session.

## Language

**Workspace**: The project folder Claude Code is working in and the starting folder for its Pi companion. It is not an access boundary.

**Companion window**: The visible terminal hosting the interactive Pi session that receives Claude's assignments.
_Avoid_: Hidden worker, headless Pi

**Pairing**: The association between a Claude Code bridge connection and the Pi session eligible to receive its assignments. An open Pi window can be unpaired and still usable by hand.

**Assignment**: A single unit of work delegated to Pi. Its brief describes the goal, file boundaries, and completion criteria; its task ID identifies that assignment, not the window.
_Avoid_: Session, job

**Task status**: The state of an assignment: queued, running, completed, failed, or interrupted. It is distinct from the companion's availability, such as idle or busy.

**Report**: The short reply Pi returns for a delegated assignment. It is not the full conversation or a record of every tool action.
_Avoid_: Transcript, log

**Collection wait**: How long Claude waits for a report on a collection request. Expiring the wait does not end the assignment.
_Avoid_: Task timeout

**File ownership**: An agreement about which agent edits which files during parallel work. It is not an enforced permission boundary.
