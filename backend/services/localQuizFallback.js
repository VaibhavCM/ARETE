// Local quiz generation fallback for ARETE.
//
// Used ONLY when every configured AI provider fails (rate limit, outage,
// missing key, malformed response). Quizzes produced here are labelled
// with provider "LOCAL_FALLBACK" everywhere they are stored or returned —
// they are never presented as AI-generated.
//
// Design rules:
//   - Questions come from a curated, verified bank matched by subject /
//     topic keywords, so content is factually correct at every difficulty.
//   - When the requested topic matches nothing in the bank, we do NOT
//     fabricate facts about it. Instead we emit honest study-method
//     questions framed around the topic (structurally true regardless of
//     subject), clearly explained. This keeps the quiz valid and useful
//     without inventing educational content.
//   - Selection is seeded per request so repeated attempts produce a
//     different order/set of questions without being random noise.

const { isNearDuplicate } = require('../utils/questionSimilarity');

const PROVIDER = 'LOCAL_FALLBACK';
const MODEL = 'local-question-bank-v1';

// --- Curated question bank ---------------------------------------------
// Each entry: keywords (lowercase, matched against subject+topics),
// questions per difficulty. All content is standard, textbook-level and
// deliberately general enough to remain accurate.
const BANK = [
  {
    keywords: ['python', 'pandas', 'numpy', 'django', 'flask'],
    questions: {
      easy: [
        {
          q: 'Which keyword defines a function in Python?',
          options: ['def', 'func', 'function', 'define'],
          correct: 'def',
          exp: '`def` starts a function definition, e.g. `def greet():`.',
        },
        {
          q: 'What type does the literal `[1, 2, 3]` create in Python?',
          options: ['list', 'tuple', 'dictionary', 'set'],
          correct: 'list',
          exp: 'Square brackets create a list, which is ordered and mutable.',
        },
        {
          q: 'Which built-in function returns the number of items in a Python list?',
          options: ['len()', 'count()', 'size()', 'length()'],
          correct: 'len()',
          exp: '`len(sequence)` returns the number of elements in the sequence.',
        },
        {
          q: 'Which operator raises a number to a power in Python?',
          options: ['**', '^', '*', '//'],
          correct: '**',
          exp: '`2 ** 3` evaluates to 8; `//` is floor division and `^` is bitwise XOR.',
        },
        {
          q: 'Which keyword starts a conditional statement in Python?',
          options: ['if', 'for', 'while', 'def'],
          correct: 'if',
          exp: '`if` evaluates a condition and runs its block when the condition is true.',
        },
        {
          q: 'How do you start a single-line comment in Python?',
          options: ['#', '//', '--', '/*'],
          correct: '#',
          exp: 'A `#` begins a comment that runs to the end of the line.',
        },
      ],
      medium: [
        {
          q: 'What does `len("Python")` return?',
          options: ['6', '5', '7', 'It raises an error'],
          correct: '6',
          exp: 'The string "Python" contains six characters, so `len` returns 6.',
        },
        {
          q: 'Which list method adds a single item to the end of a list?',
          options: ['append()', 'add()', 'push()', 'insertLast()'],
          correct: 'append()',
          exp: '`list.append(x)` adds `x` at the end; `insert` needs an index.',
        },
        {
          q: 'What does a Python dictionary store?',
          options: [
            'Key-value pairs',
            'Only numbers',
            'Items accessible only by position',
            'Only function definitions',
          ],
          correct: 'Key-value pairs',
          exp: 'A dict maps unique keys to values, e.g. `{"name": "Ada"}`.',
        },
        {
          q: 'Which statement about Python tuples is correct?',
          options: [
            'Tuples are immutable after creation',
            'Tuples can be modified like lists',
            'Tuples can hold only integers',
            'Tuples cannot be indexed',
          ],
          correct: 'Tuples are immutable after creation',
          exp: 'A tuple\'s items cannot be reassigned, though it can hold mutable objects.',
        },
        {
          q: 'What values does `range(1, 5)` produce when iterated?',
          options: ['1, 2, 3, 4', '1, 2, 3, 4, 5', '0, 1, 2, 3, 4', '2, 3, 4, 5'],
          correct: '1, 2, 3, 4',
          exp: '`range(start, stop)` includes `start` and excludes `stop`.',
        },
        {
          q: 'What is the result of `7 // 2` in Python?',
          options: ['3', '3.5', '4', '2'],
          correct: '3',
          exp: '`//` performs floor division, discarding the fractional part.',
        },
      ],
      hard: [
        {
          q: 'Which keyword does a Python generator function use to produce values lazily?',
          options: ['yield', 'return', 'emit', 'async'],
          correct: 'yield',
          exp: '`yield` suspends the function and returns one value at a time without building the full list.',
        },
        {
          q: 'What is the result of `[x * x for x in range(3) if x % 2 == 0]`?',
          options: ['[0, 4]', '[0, 1, 4]', '[4]', '[1, 9]'],
          correct: '[0, 4]',
          exp: 'Only even values 0 and 2 pass the filter, giving 0² and 2².',
        },
        {
          q: 'What does `a, b = b, a` do in Python?',
          options: [
            'Swaps the values using tuple packing and unpacking',
            'Raises a SyntaxError',
            'Works only when both are integers',
            'Creates a new class',
          ],
          correct: 'Swaps the values using tuple packing and unpacking',
          exp: 'The right-hand side is packed into a tuple before assignment to the left-hand targets.',
        },
        {
          q: 'What does `functools.lru_cache` do when applied to a function?',
          options: [
            'Caches recent results keyed by the call arguments',
            'Sorts the function\'s return values',
            'Converts recursion into a loop',
            'Limits the function to one total call',
          ],
          correct: 'Caches recent results keyed by the call arguments',
          exp: 'Repeated calls with the same hashable arguments return the cached result instead of recomputing.',
        },
        {
          q: 'What is the role of the `__init__` method in a Python class?',
          options: [
            'Initialise a newly created instance',
            'Destroy an instance when it is garbage collected',
            'Import modules for the class',
            'Declare class-level constants only',
          ],
          correct: 'Initialise a newly created instance',
          exp: 'Python calls `__init__` after creating the instance so attributes can be set up.',
        },
        {
          q: 'What is the main effect of Python\'s Global Interpreter Lock (GIL) in CPython?',
          options: [
            'Only one thread executes Python bytecode at a time per interpreter process',
            'Python cannot use any operating-system threads',
            'Every variable becomes read-only inside threads',
            'Multiprocessing is disabled on all platforms',
          ],
          correct: 'Only one thread executes Python bytecode at a time per interpreter process',
          exp: 'CPU-bound bytecode is serialized by the GIL; multiprocessing or native extensions work around it.',
        },
      ],
    },
  },
  {
    keywords: ['javascript', 'js', 'closures', 'react hooks', 'react', 'es6'],
    questions: {
      easy: [
        {
          q: 'Which keyword declares a block-scoped variable in JavaScript that can be reassigned?',
          options: ['var', 'let', 'const', 'static'],
          correct: 'let',
          exp: '`let` declares a block-scoped binding that may be reassigned; `const` cannot be reassigned and `var` is function-scoped.',
        },
        {
          q: 'What does a closure in JavaScript allow a function to do?',
          options: [
            'Access variables from its outer enclosing scope even after the outer function has returned',
            'Close the browser window',
            'Stop all other code from running',
            'Convert a function into a class',
          ],
          correct: 'Access variables from its outer enclosing scope even after the outer function has returned',
          exp: 'A closure gives a function access to its lexical scope, so outer variables remain reachable after the outer function finishes.',
        },
        {
          q: 'Which of these is a correct React hook name?',
          options: ['useState', 'useVariable', 'setStateHook', 'reactState'],
          correct: 'useState',
          exp: '`useState` is the built-in React hook for adding state to a function component.',
        },
      ],
      medium: [
        {
          q: 'What is the closure count when the following runs?\nfunction counter() { let n = 0; return () => ++n; }\nconst c = counter(); c(); c();',
          options: ['1', '2', '0', 'Error'],
          correct: '2',
          exp: 'The returned arrow function closes over `n`, which persists across calls, so the second call returns 2.',
        },
        {
          q: 'Which hook runs side effects after render and can return a cleanup function?',
          options: ['useEffect', 'useMemo', 'useRef', 'useContext'],
          correct: 'useEffect',
          exp: '`useEffect` runs after commit and supports a cleanup function returned from its callback.',
        },
        {
          q: 'What does `const` primarily prevent for object bindings?',
          options: [
            'Reassignment of the binding (properties can still change)',
            'Any modification of the object',
            'Garbage collection',
            'Strict mode errors',
          ],
          correct: 'Reassignment of the binding (properties can still change)',
          exp: '`const` fixes the binding, not the object — object properties remain mutable.',
        },
      ],
      hard: [
        {
          q: 'In a loop with `var`, all closures share one binding. Which change gives each iteration its own binding?',
          options: [
            'Replace `var` with `let` in the loop head',
            'Add "use strict" only',
            'Wrap the loop in setTimeout without changing declaration',
            'Use `const` on the loop condition',
          ],
          correct: 'Replace `var` with `let` in the loop head',
          exp: '`let` creates a fresh binding per iteration, so each closure captures its own value.',
        },
        {
          q: 'Why can `useEffect` with an empty dependency array still run twice in React 18 development?',
          options: [
            'Strict Mode intentionally remounts components to surface effect bugs',
            'Hooks are broken in React 18',
            'The dependency array must contain at least one value',
            'Because `useState` was called incorrectly',
          ],
          correct: 'Strict Mode intentionally remounts components to surface effect bugs',
          exp: 'React 18 Strict Mode double-invokes effects in development to reveal missing cleanup — production runs once.',
        },
        {
          q: 'Which statement about the temporal dead zone is correct?',
          options: [
            'Accessing a `let`/`const` before its declaration throws a ReferenceError',
            'It applies only to `var` declarations',
            'It occurs only inside classes',
            'It is a browser security feature',
          ],
          correct: 'Accessing a `let`/`const` before its declaration throws a ReferenceError',
          exp: 'Block-scoped bindings exist in the TDZ from block entry until the declaration is evaluated.',
        },
      ],
    },
  },
  {
    keywords: ['data structures', 'algorithms', 'dsa', 'big-o', 'complexity', 'sorting', 'linked list', 'tree', 'graph'],
    questions: {
      easy: [
        {
          q: 'Which data structure follows Last-In-First-Out (LIFO) order?',
          options: ['Queue', 'Stack', 'Linked list', 'Graph'],
          correct: 'Stack',
          exp: 'A stack pushes and pops from the same end, giving LIFO behaviour.',
        },
        {
          q: 'What is the average time complexity of accessing an element by index in an array?',
          options: ['O(1)', 'O(n)', 'O(n²)', 'O(log n)'],
          correct: 'O(1)',
          exp: 'Arrays store elements at contiguous, computable offsets, so indexed access is constant time.',
        },
        {
          q: 'Which traversal visits the root node first in a binary tree?',
          options: ['Preorder', 'Inorder', 'Postorder', 'Level-order only'],
          correct: 'Preorder',
          exp: 'Preorder processes root, then left subtree, then right subtree.',
        },
      ],
      medium: [
        {
          q: 'What is the average time complexity of search in a balanced binary search tree?',
          options: ['O(log n)', 'O(n)', 'O(1)', 'O(n log n)'],
          correct: 'O(log n)',
          exp: 'Each comparison halves the search space in a balanced BST.',
        },
        {
          q: 'Which sorting algorithm is stable and has O(n log n) average complexity?',
          options: ['Merge sort', 'Quick sort (worst case)', 'Selection sort', 'Bubble sort'],
          correct: 'Merge sort',
          exp: 'Merge sort is stable and guarantees O(n log n); selection and bubble are O(n²).',
        },
        {
          q: 'A queue processes elements in which order?',
          options: ['First-In-First-Out', 'Last-In-First-Out', 'Random', 'Sorted by key'],
          correct: 'First-In-First-Out',
          exp: 'Queues enqueue at the rear and dequeue from the front, giving FIFO order.',
        },
      ],
      hard: [
        {
          q: 'What is the worst-case time complexity of quicksort?',
          options: ['O(n²)', 'O(n log n)', 'O(log n)', 'O(n)'],
          correct: 'O(n²)',
          exp: 'A consistently poor pivot choice degenerates quicksort to O(n²); good pivots give O(n log n).',
        },
        {
          q: 'Which traversal of a BST yields keys in ascending order?',
          options: ['Inorder', 'Preorder', 'Postorder', 'Reverse preorder'],
          correct: 'Inorder',
          exp: 'Inorder visits left, root, right — which is sorted order for a BST.',
        },
        {
          q: 'Dijkstra\'s algorithm fails on graphs with:',
          options: ['Negative edge weights', 'Cycles', 'Disconnected nodes', 'Directed edges'],
          correct: 'Negative edge weights',
          exp: 'Dijkstra assumes non-negative weights; negative edges require Bellman-Ford.',
        },
      ],
    },
  },
  {
    keywords: ['database', 'dbms', 'sql', 'normalization', 'transaction', 'index'],
    questions: {
      easy: [
        {
          q: 'Which SQL statement retrieves rows from a table?',
          options: ['SELECT', 'INSERT', 'DELETE', 'UPDATE'],
          correct: 'SELECT',
          exp: '`SELECT` reads rows; the others modify data.',
        },
        {
          q: 'What does ACID stand for in transaction management?',
          options: [
            'Atomicity, Consistency, Isolation, Durability',
            'Access, Control, Indexing, Distribution',
            'Accuracy, Concurrency, Integrity, Deletion',
            'Assignment, Compilation, Iteration, Duplication',
          ],
          correct: 'Atomicity, Consistency, Isolation, Durability',
          exp: 'ACID describes the four guarantees a reliable transaction provides.',
        },
        {
          q: 'Which key uniquely identifies each row of a table?',
          options: ['Primary key', 'Foreign key', 'Candidate only', 'Index prefix'],
          correct: 'Primary key',
          exp: 'A primary key is unique and not null for every row.',
        },
      ],
      medium: [
        {
          q: 'A table is in 3NF when:',
          options: [
            'It is in 2NF and has no transitive dependencies on the primary key',
            'It has no primary key',
            'All columns are foreign keys',
            'It contains only one column',
          ],
          correct: 'It is in 2NF and has no transitive dependencies on the primary key',
          exp: '3NF removes non-key attributes that depend on other non-key attributes.',
        },
        {
          q: 'Which SQL clause filters rows after aggregation?',
          options: ['HAVING', 'WHERE', 'ORDER BY', 'FROM'],
          correct: 'HAVING',
          exp: '`HAVING` filters grouped results; `WHERE` filters before grouping.',
        },
        {
          q: 'What does a foreign key enforce?',
          options: [
            'Referential integrity against a referenced table',
            'Automatic sorting',
            'Data compression',
            'User permissions only',
          ],
          correct: 'Referential integrity against a referenced table',
          exp: 'A foreign key prevents rows that reference a non-existent parent row.',
        },
      ],
      hard: [
        {
          q: 'In a two-phase commit, the coordinator decides to commit only if:',
          options: [
            'Every participant voted YES in the prepare phase',
            'At least one participant voted NO',
            'The transaction log is empty',
            'All locks are released early',
          ],
          correct: 'Every participant voted YES in the prepare phase',
          exp: 'Phase one collects votes; commit proceeds only on unanimous YES.',
        },
        {
          q: 'A covering index allows a query to be answered by:',
          options: [
            'Reading only the index without touching the table rows',
            'Skipping the WHERE clause',
            'Ignoring transaction logs',
            'Bypassing the query planner',
          ],
          correct: 'Reading only the index without touching the table rows',
          exp: 'When all referenced columns are in the index, the index alone satisfies the query.',
        },
        {
          q: 'Which isolation anomaly does REPEATABLE READ prevent?',
          options: [
            'Non-repeatable reads within a transaction',
            'Phantom inserts in all implementations',
            'Dirty reads only, never anything else',
            'Deadlocks by design',
          ],
          correct: 'Non-repeatable reads within a transaction',
          exp: 'REPEATABLE READ guarantees a re-read of the same rows returns identical values.',
        },
      ],
    },
  },
  {
    keywords: ['operating system', 'os ', 'process', 'scheduling', 'deadlock', 'memory management'],
    questions: {
      easy: [
        {
          q: 'Which component schedules CPU time among processes?',
          options: ['Process scheduler', 'File system', 'Linker', 'Assembler'],
          correct: 'Process scheduler',
          exp: 'The scheduler decides which process runs and for how long.',
        },
        {
          q: 'What is a process?',
          options: [
            'A program in execution',
            'A file on disk',
            'A hardware device',
            'A programming language',
          ],
          correct: 'A program in execution',
          exp: 'A process is a running instance of a program with its own address space.',
        },
        {
          q: 'Which memory area holds function calls and local variables at runtime?',
          options: ['Stack', 'Heap only', 'Cache', 'Register file'],
          correct: 'Stack',
          exp: 'The call stack stores return addresses and local variables.',
        },
      ],
      medium: [
        {
          q: 'Round-robin scheduling is primarily designed to:',
          options: [
            'Provide fair CPU sharing with a fixed time quantum',
            'Minimize disk seeks',
            'Increase memory usage',
            'Eliminate all context switches',
          ],
          correct: 'Provide fair CPU sharing with a fixed time quantum',
          exp: 'Each process gets a short slice, then rotates — optimising responsiveness.',
        },
        {
          q: 'Which condition is NOT one of the four necessary conditions for deadlock?',
          options: ['Preemption', 'Mutual exclusion', 'Hold and wait', 'Circular wait'],
          correct: 'Preemption',
          exp: 'The four conditions are mutual exclusion, hold and wait, no preemption, and circular wait.',
        },
        {
          q: 'Virtual memory allows:',
          options: [
            'Processes to address more memory than physical RAM via paging',
            'Faster CPU clock speeds',
            'Automatic code compilation',
            'Removal of the need for an OS',
          ],
          correct: 'Processes to address more memory than physical RAM via paging',
          exp: 'Paging maps virtual pages to physical frames, backing overflow with disk.',
        },
      ],
      hard: [
        {
          q: 'Belady\'s anomaly occurs when:',
          options: [
            'Adding page frames increases page faults for FIFO replacement',
            'CPU cache gets larger',
            'A process terminates early',
            'Disk latency decreases',
          ],
          correct: 'Adding page frames increases page faults for FIFO replacement',
          exp: 'Belady showed FIFO can fault more with more frames — LRU and stack algorithms avoid it.',
        },
        {
          q: 'Which scheduling algorithm can cause starvation of long jobs?',
          options: ['Shortest Job First', 'Round Robin', 'FCFS', 'Multilevel round robin with aging'],
          correct: 'Shortest Job First',
          exp: 'SJF continuously favors short jobs; aging is the standard remedy.',
        },
        {
          q: 'In a multilevel feedback queue, a process is demoted when:',
          options: [
            'It exhausts its CPU quantum at the current level',
            'It opens a file',
            'It reads from stdin',
            'It is created',
          ],
          correct: 'It exhausts its CPU quantum at the current level',
          exp: 'Exhausting the quantum moves it to a lower-priority queue, preferring interactive tasks.',
        },
      ],
    },
  },
  {
    keywords: ['computer network', 'networking', 'tcp', 'ip', 'osi', 'protocol', 'http'],
    questions: {
      easy: [
        {
          q: 'How many layers are in the OSI reference model?',
          options: ['7', '4', '5', '8'],
          correct: '7',
          exp: 'OSI has Physical, Data Link, Network, Transport, Session, Presentation and Application layers.',
        },
        {
          q: 'Which protocol reliably delivers packets in order?',
          options: ['TCP', 'UDP', 'ICMP', 'ARP'],
          correct: 'TCP',
          exp: 'TCP provides connection-oriented, ordered, retransmitted delivery.',
        },
        {
          q: 'What does IP primarily provide?',
          options: [
            'Logical addressing and routing between networks',
            'Email encryption',
            'Web page formatting',
            'Disk partitioning',
          ],
          correct: 'Logical addressing and routing between networks',
          exp: 'IP handles addressing packets and routing them across networks.',
        },
      ],
      medium: [
        {
          q: 'Which layer of OSI is responsible for end-to-end error recovery and flow control?',
          options: ['Transport', 'Network', 'Data Link', 'Session'],
          correct: 'Transport',
          exp: 'Layer 4 (TCP/UDP) provides end-to-end delivery services.',
        },
        {
          q: 'What is the default port for HTTPS?',
          options: ['443', '80', '8080', '25'],
          correct: '443',
          exp: 'HTTPS runs over TLS on port 443; plain HTTP uses 80.',
        },
        {
          q: 'DNS primarily resolves:',
          options: [
            'Domain names to IP addresses',
            'MAC addresses to ports',
            'Files to hashes',
            'Users to passwords',
          ],
          correct: 'Domain names to IP addresses',
          exp: 'DNS translates human-readable names into network addresses.',
        },
      ],
      hard: [
        {
          q: 'In TCP, what does a zero window advertisement indicate?',
          options: [
            'The receiver buffer is full and the sender must pause',
            'The connection has closed',
            'Congestion has cleared',
            'The packet was lost',
          ],
          correct: 'The receiver buffer is full and the sender must pause',
          exp: 'Zero-window signals the receiver cannot accept more data until it drains its buffer.',
        },
        {
          q: 'Which BGP property makes a route preferred when all else is equal?',
          options: [
            'Highest local preference, then shortest AS-path',
            'Lowest MAC address',
            'Newest TCP port',
            'Shortest subnet mask only',
          ],
          correct: 'Highest local preference, then shortest AS-path',
          exp: 'BGP decision order starts with LOCAL_PREF, then AS-path length among other attributes.',
        },
        {
          q: 'A SYN flood attack exploits:',
          options: [
            'Half-open connection state consuming server backlog',
            'DNS cache poisoning only',
            'TLS handshake compression',
            'Routing table overflow',
          ],
          correct: 'Half-open connection state consuming server backlog',
          exp: 'Unanswered SYN requests exhaust the backlog of half-open connections.',
        },
      ],
    },
  },
  {
    keywords: ['artificial intelligence', 'machine learning', ' ai ', ' ml ', 'neural', 'deep learning', 'regression', 'classification'],
    questions: {
      easy: [
        {
          q: 'Which learning type uses labelled data?',
          options: ['Supervised learning', 'Unsupervised learning', 'Reinforcement only', 'Random learning'],
          correct: 'Supervised learning',
          exp: 'Supervised learning trains on input/output pairs (labels).',
        },
        {
          q: 'Clustering is an example of:',
          options: ['Unsupervised learning', 'Supervised classification', 'Reinforcement learning', 'Compiled learning'],
          correct: 'Unsupervised learning',
          exp: 'Clustering groups unlabeled data by similarity.',
        },
        {
          q: 'What does a neuron in a neural network compute?',
          options: [
            'A weighted sum passed through an activation function',
            'A database query',
            'A sorting key',
            'A file path',
          ],
          correct: 'A weighted sum passed through an activation function',
          exp: 'Inputs are weighted, summed, biased and passed through a non-linear activation.',
        },
      ],
      medium: [
        {
          q: 'Overfitting means the model:',
          options: [
            'Learns noise in training data and generalises poorly',
            'Has too few parameters',
            'Trains too slowly',
            'Uses no activation function',
          ],
          correct: 'Learns noise in training data and generalises poorly',
          exp: 'Overfitting fits training specifics at the cost of unseen-data performance.',
        },
        {
          q: 'K-Means clustering aims to minimise:',
          options: [
            'Within-cluster sum of squared distances to centroids',
            'The number of features',
            'Training time only',
            'The learning rate',
          ],
          correct: 'Within-cluster sum of squared distances to centroids',
          exp: 'K-Means alternates assignment and update steps to reduce within-cluster variance.',
        },
        {
          q: 'Which metric is unsuitable alone for highly imbalanced classes?',
          options: ['Accuracy', 'Precision', 'Recall', 'F1 score'],
          correct: 'Accuracy',
          exp: 'A majority-class predictor can score high accuracy while being useless.',
        },
      ],
      hard: [
        {
          q: 'In gradient descent, a learning rate that is too large typically causes:',
          options: [
            'Oscillation or divergence instead of convergence',
            'Perfect convergence always',
            'Zero gradients',
            'Automatic regularisation',
          ],
          correct: 'Oscillation or divergence instead of convergence',
          exp: 'Oversized steps jump past minima and can make the loss grow.',
        },
        {
          q: 'The vanishing gradient problem mainly affects:',
          options: [
            'Very deep networks with saturating activations',
            'Linear regression with one feature',
            'Decision stumps',
            'K-nearest neighbours',
          ],
          correct: 'Very deep networks with saturating activations',
          exp: 'Repeated small derivatives shrink gradients so early layers barely update.',
        },
        {
          q: 'What does L2 regularisation add to the loss?',
          options: [
            'A penalty proportional to the square of weight magnitudes',
            'A penalty on the number of layers',
            'A penalty on training epochs',
            'A penalty on the bias only',
          ],
          correct: 'A penalty proportional to the square of weight magnitudes',
          exp: 'L2 adds λ·Σw², discouraging large weights and reducing overfitting.',
        },
      ],
    },
  },
  {
    keywords: ['mathematics', 'math', 'algebra', 'calculus', 'statistics', 'probability', 'geometry'],
    questions: {
      easy: [
        {
          q: 'What is the derivative of x² with respect to x?',
          options: ['2x', 'x', '2', 'x³/3'],
          correct: '2x',
          exp: 'By the power rule, d/dx xⁿ = n·xⁿ⁻¹, so x² → 2x.',
        },
        {
          q: 'The probability of a certain event is:',
          options: ['1', '0', '0.5', 'Undefined'],
          correct: '1',
          exp: 'Certain events have probability 1; impossible events have 0.',
        },
        {
          q: 'What is the mean of 2, 4, 6?',
          options: ['4', '3', '5', '12'],
          correct: '4',
          exp: 'Mean = (2+4+6)/3 = 4.',
        },
      ],
      medium: [
        {
          q: 'The derivative of sin(x) is:',
          options: ['cos(x)', '-sin(x)', 'tan(x)', '-cos(x)'],
          correct: 'cos(x)',
          exp: 'Standard result: d/dx sin x = cos x.',
        },
        {
          q: 'For independent events A and B, P(A and B) equals:',
          options: ['P(A)·P(B)', 'P(A)+P(B)', 'P(A)/P(B)', '0'],
          correct: 'P(A)·P(B)',
          exp: 'Independence turns the joint probability into a product.',
        },
        {
          q: 'The quadratic formula solves equations of the form:',
          options: [
            'ax² + bx + c = 0',
            'ax + b = 0 only',
            'x³ = 1',
            'sin(x) = 0',
          ],
          correct: 'ax² + bx + c = 0',
          exp: 'x = (−b ± √(b²−4ac)) / 2a applies to quadratic equations.',
        },
      ],
      hard: [
        {
          q: 'The mean value theorem states that for f continuous on [a,b] and differentiable on (a,b), there exists c in (a,b) with:',
          options: [
            "f'(c) = (f(b) − f(a)) / (b − a)",
            "f'(c) = 0 always",
            'f(c) = f(a) + f(b)',
            "f'(c) = c",
          ],
          correct: "f'(c) = (f(b) − f(a)) / (b − a)",
          exp: 'The tangent at some interior point is parallel to the secant line.',
        },
        {
          q: 'Bayes\' theorem relates:',
          options: [
            'Posterior probability to prior and likelihood',
            'Sine to cosine only',
            'Matrices to vectors',
            'Limits to integrals only',
          ],
          correct: 'Posterior probability to prior and likelihood',
          exp: 'P(A|B) = P(B|A)·P(A) / P(B).',
        },
        {
          q: 'The sum of an infinite geometric series with |r| < 1 and first term a is:',
          options: ['a / (1 − r)', 'a·r', 'a(1 − r)', 'Infinite'],
          correct: 'a / (1 − r)',
          exp: 'Convergent geometric series sum to a/(1−r).',
        },
      ],
    },
  },
  {
    keywords: ['physics', 'chemistry', 'biology', 'science'],
    questions: {
      easy: [
        {
          q: 'Which force pulls objects toward the Earth\'s centre?',
          options: ['Gravity', 'Magnetism only', 'Friction', 'Buoyancy'],
          correct: 'Gravity',
          exp: 'Gravitational attraction acts toward the Earth\'s centre of mass.',
        },
        {
          q: 'The chemical symbol for water is:',
          options: ['H₂O', 'CO₂', 'O₂', 'NaCl'],
          correct: 'H₂O',
          exp: 'Water is two hydrogen atoms bonded to one oxygen atom.',
        },
        {
          q: 'Which organelle is the powerhouse of the cell?',
          options: ['Mitochondria', 'Ribosome', 'Nucleolus', 'Golgi body'],
          correct: 'Mitochondria',
          exp: 'Mitochondria perform cellular respiration to produce ATP.',
        },
      ],
      medium: [
        {
          q: 'Speed of light in vacuum is approximately:',
          options: ['3 × 10⁸ m/s', '3 × 10⁶ m/s', '3 × 10⁵ m/s', '3 × 10¹⁰ m/s'],
          correct: '3 × 10⁸ m/s',
          exp: 'c ≈ 299,792,458 m/s.',
        },
        {
          q: 'Photosynthesis primarily occurs in:',
          options: ['Chloroplasts', 'Mitochondria', 'Lysosomes', 'Nucleus'],
          correct: 'Chloroplasts',
          exp: 'Chlorophyll in chloroplasts captures light energy.',
        },
        {
          q: 'A pH of 7 is:',
          options: ['Neutral', 'Strongly acidic', 'Strongly basic', 'Impossible'],
          correct: 'Neutral',
          exp: 'Below 7 is acidic, above 7 is basic, exactly 7 is neutral.',
        },
      ],
      hard: [
        {
          q: 'According to Newton\'s second law, F = ma implies:',
          options: [
            'Acceleration is proportional to force and inversely proportional to mass',
            'Force equals energy',
            'Mass changes with speed always',
            'Acceleration is always zero',
          ],
          correct: 'Acceleration is proportional to force and inversely proportional to mass',
          exp: 'Rearranging gives a = F/m.',
        },
        {
          q: 'Which bond forms when electrons are shared between atoms?',
          options: ['Covalent bond', 'Ionic bond', 'Metallic bond', 'Hydrogen bond only'],
          correct: 'Covalent bond',
          exp: 'Shared electron pairs form covalent bonds; ionic bonds involve transfer.',
        },
        {
          q: 'DNA replication is:',
          options: [
            'Semi-conservative — each new helix keeps one parental strand',
            'Conservative — parental helix is fully restored',
            'Dispersive only in prokaryotes',
            'Random without templates',
          ],
          correct: 'Semi-conservative — each new helix keeps one parental strand',
          exp: 'Meselson-Stahl demonstrated one old and one new strand per daughter helix.',
        },
      ],
    },
  },
  {
    keywords: ['english', 'grammar', 'communication', 'language'],
    questions: {
      easy: [
        {
          q: 'Which word is a verb in "She quickly writes letters"?',
          options: ['writes', 'quickly', 'she', 'letters'],
          correct: 'writes',
          exp: '`writes` expresses the action performed by the subject.',
        },
        {
          q: 'Which is a synonym for "happy"?',
          options: ['Joyful', 'Angry', 'Tired', 'Lazy'],
          correct: 'Joyful',
          exp: 'Joyful shares the meaning of happy.',
        },
        {
          q: 'A word that opposes another is called:',
          options: ['Antonym', 'Synonym', 'Homonym', 'Acronym'],
          correct: 'Antonym',
          exp: 'Antonyms have opposite meanings (e.g. hot/cold).',
        },
      ],
      medium: [
        {
          q: 'Which sentence is in the passive voice?',
          options: [
            'The letter was written by Ravi',
            'Ravi wrote the letter',
            'Ravi is writing',
            'Ravi will write',
          ],
          correct: 'The letter was written by Ravi',
          exp: 'Passive voice makes the object the grammatical subject.',
        },
        {
          q: 'Which punctuation introduces a list or explanation after an independent clause?',
          options: ['Colon', 'Comma only', 'Apostrophe', 'Hyphen'],
          correct: 'Colon',
          exp: 'A colon signals that what follows elaborates the preceding clause.',
        },
        {
          q: '"Although it rained, we played." What does "although" introduce?',
          options: ['A concessive clause', 'A noun clause', 'An imperative', 'A preposition only'],
          correct: 'A concessive clause',
          exp: 'Concessive clauses acknowledge a contrasting circumstance.',
        },
      ],
      hard: [
        {
          q: 'Which figure of speech gives human traits to non-human things?',
          options: ['Personification', 'Alliteration', 'Onomatopoeia', 'Hyperbole'],
          correct: 'Personification',
          exp: 'Personification attributes human qualities to objects or ideas.',
        },
        {
          q: 'The past perfect tense is formed with:',
          options: [
            'had + past participle',
            'has + past participle',
            'will + base verb',
            'is + verb-ing',
          ],
          correct: 'had + past participle',
          exp: 'Past perfect marks an action completed before another past action.',
        },
        {
          q: 'An adjective modifies a:',
          options: ['Noun or pronoun', 'Verb only', 'Preposition', 'Conjunction'],
          correct: 'Noun or pronoun',
          exp: 'Adjectives describe or qualify nouns and pronouns.',
        },
      ],
    },
  },
];

// Honest, topic-framed study-method questions used when the requested
// topic matches no bank entry. These assert nothing factual about the
// subject itself, so they can never be wrong — and every explanation
// says so.
function buildGenericQuestions(topic, difficulty, count) {
  const stems = [
    {
      q: `When starting to study "${topic}", which approach builds the strongest foundation?`,
      options: [
        'Learn the core definitions first, then apply them to simple examples',
        'Memorise advanced material before the basics',
        'Avoid practising until the theory is fully memorised',
        'Skip examples entirely',
      ],
      correct: 'Learn the core definitions first, then apply them to simple examples',
      exp: 'Foundational definitions plus early application is the most reliable route into any new subject.',
    },
    {
      q: `Which study method best checks your understanding of "${topic}"?`,
      options: [
        'Explaining the concept aloud without looking at notes',
        'Reading the same page repeatedly without testing',
        'Highlighting every line in the chapter',
        'Copying notes word for word',
      ],
      correct: 'Explaining the concept aloud without looking at notes',
      exp: 'Active recall — retrieving and explaining without cues — produces durable learning.',
    },
    {
      q: `What is the most effective way to review "${topic}" over time?`,
      options: [
        'Spaced revisits over days and weeks rather than one long session',
        'A single session the night before',
        'Re-reading once and never returning to it',
        'Skipping review once you feel confident',
      ],
      correct: 'Spaced revisits over days and weeks rather than one long session',
      exp: 'Spaced repetition combats the forgetting curve far better than massed practice.',
    },
    {
      q: `When you get a "${topic}" practice question wrong, what should you do first?`,
      options: [
        'Read the explanation, identify the exact gap, and retry a similar question',
        'Ignore it and move on permanently',
        'Change the answer randomly next time',
        'Assume the question was defective',
      ],
      correct: 'Read the explanation, identify the exact gap, and retry a similar question',
      exp: 'Diagnosing the specific misunderstanding and retesting it is what turns errors into mastery.',
    },
    {
      q: `Which resource combination works best for mastering "${topic}"?`,
      options: [
        'A structured source, worked examples, and regular self-testing',
        'One video watched repeatedly',
        'Notes without any practice questions',
        'Reading only the summary line',
      ],
      correct: 'A structured source, worked examples, and regular self-testing',
      exp: 'Explanation plus worked examples plus retrieval practice is the best-supported combination.',
    },
    {
      q: `How should difficulty progress when learning "${topic}"?`,
      options: [
        'Easy recall first, then application, then analysis of harder problems',
        'Hardest problems first to save time',
        'Only easy questions to stay confident',
        'Random difficulty with no progression',
      ],
      correct: 'Easy recall first, then application, then analysis of harder problems',
      exp: 'A gradual climb from recall to application avoids overload and builds transferable skill.',
    },
    {
      q: `What is the best way to use "${topic}" notes before an exam?`,
      options: [
        'Reconstruct them from memory, then check against the original',
        'Read them through once quickly',
        'Highlight them again in a new colour',
        'Copy them into a fresh notebook',
      ],
      correct: 'Reconstruct them from memory, then check against the original',
      exp: 'Reconstruction is active recall — far more effective than passive re-reading.',
    },
    {
      q: `Which habit most improves long-term retention of "${topic}"?`,
      options: [
        'Interleaving "${topic}" with related problems instead of drilling one type',
        'Studying only one question type for hours',
        'Avoiding difficult questions',
        'Studying without breaks indefinitely',
      ],
      correct: `Interleaving "${topic}" with related problems instead of drilling one type`,
      exp: 'Interleaving forces you to choose the right method, which improves discrimination and retention.',
    },
    {
      q: `When grouping "${topic}" into topics for revision, what works best?`,
      options: [
        'Cluster related concepts together and track confidence per cluster',
        'Treat every page as unrelated',
        'Revise in the order the pages were printed only',
        'Group by page colour',
      ],
      correct: 'Cluster related concepts together and track confidence per cluster',
      exp: 'Concept clustering exposes which idea-groups are solid and which need work.',
    },
    {
      q: `How soon after first studying "${topic}" should you test yourself?`,
      options: [
        'Within a day, then at increasing intervals',
        'Only weeks later',
        'Immediately and never again',
        'Never — testing causes anxiety only',
      ],
      correct: 'Within a day, then at increasing intervals',
      exp: 'An early first test plus expanding gaps matches how memory consolidates.',
    },
    {
      q: `Which description best fits an effective "${topic}" study session?`,
      options: [
        'A focused block with a clear goal, followed by a short break',
        'An endless session with no goal',
        'Passive listening while doing something else',
        'Studying only when motivation feels perfect',
      ],
      correct: 'A focused block with a clear goal, followed by a short break',
      exp: 'Time-boxed, goal-driven sessions with breaks sustain attention and completion.',
    },
    {
      q: `To strengthen "${topic}" problem-solving, you should:`,
      options: [
        'Attempt problems before reading the solution, then compare approaches',
        'Read solutions first every time',
        'Avoid problems until the theory is perfect',
        'Memorise solutions word for word',
      ],
      correct: 'Attempt problems before reading the solution, then compare approaches',
      exp: 'Struggling productively first makes the solution meaningful and memorable.',
    },
    {
      q: `Which technique best reveals gaps in your "${topic}" understanding?`,
      options: [
        'Answering questions without notes, then checking the explanation',
        'Re-reading the chapter while highlighting',
        'Copying a summary into a new document',
        'Watching a video at double speed without pausing',
      ],
      correct: 'Answering questions without notes, then checking the explanation',
      exp: 'Testing yourself without cues exposes exactly what you cannot yet retrieve.',
    },
    {
      q: `When notes on "${topic}" feel disorganised, the best first step is to:`,
      options: [
        'Group related ideas under clear headings and list the key terms',
        'Delete everything and start from a blank page',
        'Read only the final page',
        'Memorise the page order instead of the ideas',
      ],
      correct: 'Group related ideas under clear headings and list the key terms',
      exp: 'Structuring ideas by relationship makes them easier to encode and retrieve.',
    },
    {
      q: `What makes a "${topic}" practice question most useful for learning?`,
      options: [
        'Reviewing the explanation to see why the wrong options are wrong',
        'Checking only whether the final score looks high',
        'Skipping feedback when the answer feels right',
        'Memorising the answer position in the list',
      ],
      correct: 'Reviewing the explanation to see why the wrong options are wrong',
      exp: 'Studying distractors and explanations corrects partial understanding.',
    },
    {
      q: `How should you handle a "${topic}" concept you keep forgetting?`,
      options: [
        'Retrieve it briefly at spaced intervals until recall is automatic',
        'Read it once more and never revisit it',
        'Avoid any question that mentions it',
        'Replace it with a different topic',
      ],
      correct: 'Retrieve it briefly at spaced intervals until recall is automatic',
      exp: 'Repeated spaced retrieval strengthens weak memories far more than massed re-reading.',
    },
    {
      q: `Which plan gives the most balanced preparation for a "${topic}" assessment?`,
      options: [
        'Review key ideas, practise mixed questions, then analyse your errors',
        'Only re-read notes the night before',
        'Only attempt the hardest questions from the start',
        'Study only the examples you already understand',
      ],
      correct: 'Review key ideas, practise mixed questions, then analyse your errors',
      exp: 'Combining review, varied practice and error analysis covers encoding, retrieval and correction.',
    },
  ];

  // Difficulty shifts emphasis only within honest study-method content:
  // easy = single-concept recall, medium = choosing between strategies,
  // hard = sequencing/combining strategies.
  const ordered =
    difficulty === 'hard'
      ? [...stems].reverse()
      : difficulty === 'medium'
        ? [...stems].sort((a, b) => a.q.length - b.q.length)
        : stems;

  const seen = new Set();
  const picked = [];
  for (const item of ordered) {
    if (picked.length >= count) break;
    if (seen.has(item.q)) continue;
    seen.add(item.q);
    picked.push(item);
  }
  return picked;
}

function keywordScore(haystack, entry) {
  if (!haystack) return 0;
  return entry.keywords.reduce(
    (acc, kw) => (haystack.includes(kw.trim()) ? acc + kw.trim().length : acc),
    0
  );
}

function matchBank(subject, topics) {
  // Topic keywords weigh more than subject keywords: a topic like "Python"
  // under subject "Computer Science" must match the Python bank, not a
  // generic "science" entry.
  const topicHaystack = (Array.isArray(topics) ? topics : [topics]).join(' ').toLowerCase();
  const subjectHaystack = String(subject || '').toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const entry of BANK) {
    const score =
      keywordScore(topicHaystack, entry) * 10 + keywordScore(subjectHaystack, entry);
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }
  return bestScore > 0 ? best : null;
}

// Small deterministic PRNG (mulberry32) seeded from request details so
// two attempts at the same quiz settings still differ, but a single
// request is reproducible for tests.
function seededRandom(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shuffleWithSeed(items, rand) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// --- Parametric question generation ---------------------------------------
// Genuinely fresh questions (not reshuffles of a fixed set): templates with
// seeded random operands whose correct answers and distractors are computed
// exactly. Used for Python and mathematics, where answers are mechanically
// derivable. Every generated question still passes the same near-duplicate
// filtering against recent history as bank questions.
function intIn(rand, min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}

function optionsFor(correct, distractors) {
  const seen = new Set([String(correct)]);
  const opts = [String(correct)];
  for (const d of distractors) {
    const s = String(d);
    if (!seen.has(s)) {
      seen.add(s);
      opts.push(s);
    }
  }
  let filler = 0;
  while (opts.length < 4) {
    filler += 1;
    const s = String(Number(correct) + filler * 3);
    if (!seen.has(s)) {
      seen.add(s);
      opts.push(s);
    }
  }
  return opts.slice(0, 4);
}

function buildParametricPool(kind, level, rand) {
  const items = [];
  if (kind === 'python') {
    const words = ['palette', 'keyboard', 'mountain', 'elephant', 'notebook', 'umbrella', 'backpack', 'chocolate', 'pyramid', 'telescope'];
    for (let i = 0; i < 14; i += 1) {
      const a = intIn(rand, 2, 19);
      const b = intIn(rand, 2, 15);
      const c = intIn(rand, 2, 9);
      const word = words[intIn(rand, 0, words.length - 1)];
      const idx = intIn(rand, 0, 3);
      const listVals = [intIn(rand, 3, 30), intIn(rand, 31, 60), intIn(rand, 61, 90), intIn(rand, 91, 120)];
      const templates = [
        {
          q: `What is the result of \`${a} + ${b} * ${c}\` in Python?`,
          correct: String(a + b * c),
          options: optionsFor(a + b * c, [a + b + c, (a + b) * c, a * b * c]),
          exp: `Multiplication binds tighter than addition, so this is ${a} + (${b} × ${c}) = ${a + b * c}.`,
        },
        {
          q: `What does \`len("${word}")\` return in Python?`,
          correct: String(word.length),
          options: optionsFor(word.length, [word.length - 1, word.length + 1, word.length + 2]),
          exp: `"${word}" has ${word.length} characters.`,
        },
        {
          q: `What is \`${JSON.stringify(listVals)}[${idx}]\` in Python?`,
          correct: String(listVals[idx]),
          options: optionsFor(listVals[idx], [listVals[(idx + 1) % 4], listVals[(idx + 2) % 4], listVals[(idx + 3) % 4]]),
          exp: `Index ${idx} addresses the ${['first', 'second', 'third', 'fourth'][idx]} element, ${listVals[idx]} (indices start at 0).`,
        },
        {
          q: `What is the result of \`${a} // ${Math.max(2, Math.floor(b / 3))}\` in Python?`,
          correct: String(Math.floor(a / Math.max(2, Math.floor(b / 3)))),
          options: optionsFor(Math.floor(a / Math.max(2, Math.floor(b / 3))), [Math.ceil(a / Math.max(2, Math.floor(b / 3))), a - Math.max(2, Math.floor(b / 3))]),
          exp: `\`//\` is floor division: ${a} ÷ ${Math.max(2, Math.floor(b / 3))} rounds down to ${Math.floor(a / Math.max(2, Math.floor(b / 3)))}.`,
        },
        {
          q: `What is the result of \`${a} % ${c}\` in Python?`,
          correct: String(a % c),
          options: optionsFor(a % c, [Math.floor(a / c), a - c, a + c]),
          exp: `\`${a} % ${c}\` is the remainder when ${a} is divided by ${c}, which is ${a % c}.`,
        },
        {
          q: `How many values does \`range(${a}, ${a + b})\` produce in Python?`,
          correct: String(b),
          options: optionsFor(b, [b - 1, b + 1, b + 2]),
          exp: `\`range(start, stop)\` excludes \`stop\`, so it yields ${a + b} − ${a} = ${b} values.`,
        },
      ];
      const hardTemplates = [
        {
          q: `What is the result of \`[${'x * x for x in range(' + c + ') if x % 2 == 0'}]\` in Python?`,
          correct: JSON.stringify(Array.from({ length: c }, (_, x) => x).filter((x) => x % 2 === 0).map((x) => x * x)),
          options: optionsFor(
            JSON.stringify(Array.from({ length: c }, (_, x) => x).filter((x) => x % 2 === 0).map((x) => x * x)),
            [JSON.stringify(Array.from({ length: c }, (_, x) => x).map((x) => x * x)), JSON.stringify([0]), JSON.stringify(Array.from({ length: c + 1 }, (_, x) => x).filter((x) => x % 2 === 0).map((x) => x * x))]
          ),
          exp: 'Only even values pass the filter, and each is squared.',
        },
        {
          q: `What is the result of \`${a} ** 2 + ${b}\` in Python?`,
          correct: String(a * a + b),
          options: optionsFor(a * a + b, [a * 2 + b, a * a * b, (a + b) * (a + b)]),
          exp: `\`${a} ** 2\` is ${a * a}; adding ${b} gives ${a * a + b}.`,
        },
        {
          q: `What is \`"abcdef"[${idx}:${idx + 3}]\` in Python?`,
          correct: 'abcdef'.slice(idx, idx + 3),
          options: ['abcdef'.slice(idx, idx + 4), 'abcdef'.slice(idx + 1, idx + 3), 'abcdef'.slice(0, idx + 3)],
          exp: 'Slicing takes indices start up to but not including end.',
        },
      ];
      const pool = level === 'hard' ? [...templates.slice(0, 3), ...hardTemplates, ...hardTemplates] : templates;
      const t = pool[intIn(rand, 0, pool.length - 1)];
      items.push({ q: t.q, options: t.options, correct: t.correct, exp: t.exp });
    }
  } else if (kind === 'math') {
    for (let i = 0; i < 14; i += 1) {
      const a = intIn(rand, 3, 25);
      const b = intIn(rand, 3, 19);
      const n = intIn(rand, 2, 6);
      const templates = [
        {
          q: `What is the derivative of x^${n} with respect to x?`,
          correct: `${n}x^${n - 1}`,
          options: [`${n}x^${n - 1}`, `x^${n - 1}`, `${n}x^${n}`, `${n - 1}x^${n}`],
          exp: `By the power rule, d/dx x^${n} = ${n}·x^${n - 1}.`,
        },
        {
          q: `What is the mean of ${a}, ${b} and ${(a + b) / 2}?`,
          correct: String((a + b) / 2),
          options: optionsFor((a + b) / 2, [a, b, a + b]),
          exp: `The values sum to ${a + b + (a + b) / 2}; dividing by 3 gives ${(a + b) / 2}.`,
        },
        {
          q: `What is ${a} × ${b}?`,
          correct: String(a * b),
          options: optionsFor(a * b, [a * b + a, a * b - b, a + b]),
          exp: `${a} × ${b} = ${a * b}.`,
        },
        {
          q: `What is ${a * b} ÷ ${b}?`,
          correct: String(a),
          options: optionsFor(a, [b, a - 1, a + 1]),
          exp: `${a * b} ÷ ${b} = ${a} because ${a} × ${b} = ${a * b}.`,
        },
        {
          q: `If f(x) = x^2 + ${b}x, what is f(${n})?`,
          correct: String(n * n + b * n),
          options: optionsFor(n * n + b * n, [n * n + b, n + b * n, (n + b) * (n + b)]),
          exp: `f(${n}) = ${n}^2 + ${b}×${n} = ${n * n + b * n}.`,
        },
      ];
      const t = templates[intIn(rand, 0, templates.length - 1)];
      items.push({ q: t.q, options: t.options, correct: t.correct, exp: t.exp });
    }
  }
  return items;
}

/**
 * Generate a quiz without any external AI provider.
 *
 * @returns {{questions: Array, aiMetadata: {provider: string, model: string, source: string}}}
 *   Same shape as aiService.generateQuiz so controllers can persist it
 *   unchanged. `aiMetadata.provider` is always "LOCAL_FALLBACK".
 */
function generate({ subject = '', topics = [], difficulty = 'easy', numberOfQuestions = 10, language = 'en', avoidQuestions = [] } = {}) {
  const count = Math.min(50, Math.max(1, parseInt(numberOfQuestions, 10) || 10));
  const level = ['easy', 'medium', 'hard'].includes(String(difficulty).toLowerCase())
    ? String(difficulty).toLowerCase()
    : 'easy';
  const topicList = (Array.isArray(topics) ? topics : [topics])
    .map((t) => String(t || '').trim())
    .filter(Boolean);
  const primaryTopic = topicList[0] || String(subject || '').trim() || 'General studies';

  const seed = hashString(
    [primaryTopic, topicList.join('|'), level, count, Date.now(), Math.random()].join('::')
  );
  const rand = seededRandom(seed);

  const avoidTexts = (Array.isArray(avoidQuestions) ? avoidQuestions : [])
    .map((item) => String(typeof item === 'string' ? item : (item && item.question) || '').trim())
    .filter(Boolean);

  const bankEntry = matchBank(subject, topicList);
  const bankPool = bankEntry ? bankEntry.questions[level] || bankEntry.questions.easy : [];
  // Parametric items (Python/math) join the pool with freshly-seeded
  // operands on every generation, so repeated requests produce genuinely
  // new questions instead of reshuffling a handful of fixed ones.
  const parametricKind = bankEntry && bankEntry.keywords.includes('python')
    ? 'python'
    : bankEntry && bankEntry.keywords.includes('mathematics')
      ? 'math'
      : null;
  const pool = parametricKind
    ? [...bankPool, ...buildParametricPool(parametricKind, level, rand)]
    : bankPool;

  const questions = [];
  const chosenTexts = [];
  const duplicatesInQuiz = (text) =>
    chosenTexts.some((chosen) => isNearDuplicate(text, chosen));
  const matchesHistory = (text) =>
    avoidTexts.some((prior) => isNearDuplicate(text, prior));

  const pushQuestion = ({ q, options, correct, exp, subtopic }) => {
    if (questions.length >= count) return;
    if (duplicatesInQuiz(q)) return;
    chosenTexts.push(q);
    questions.push({
      question: q,
      options: shuffleWithSeed(options, rand),
      correctAnswer: correct,
      explanation: exp,
      questionType: 'mcq',
      maximumMarks: 5,
      topic: primaryTopic.slice(0, 80),
      subtopic,
      difficulty: level,
      aiGenerated: false,
      source: PROVIDER,
    });
  };

  // 1) Curated bank questions first. Questions not present in recent history
  //    are preferred.
  const shuffledPool = shuffleWithSeed(pool, rand);
  const novelPool = shuffledPool.filter((item) => !matchesHistory(item.q));
  const reusedPool = shuffledPool.filter((item) => matchesHistory(item.q));
  const pushBankItem = (item) =>
    pushQuestion({
      q: item.q,
      options: item.options,
      correct: item.correct,
      exp: item.exp,
      subtopic: bankEntry ? (bankEntry.keywords[0] || '').trim().slice(0, 120) : '',
    });
  for (const item of novelPool) pushBankItem(item);

  // 2) Top up with honest study-method questions framed around the topic,
  //    preferring stems not used in recent quizzes.
  const allGeneric = buildGenericQuestions(primaryTopic, level, 100);
  const novelGeneric = allGeneric.filter((item) => !matchesHistory(item.q));
  const reusedGeneric = allGeneric.filter((item) => matchesHistory(item.q));
  const pushGenericItem = (item) =>
    pushQuestion({
      q: item.q,
      options: item.options,
      correct: item.correct,
      exp: item.exp,
      subtopic: '',
    });
  for (const item of novelGeneric) {
    if (questions.length >= count) break;
    pushGenericItem(item);
  }

  // 3) Only if every novel source is exhausted, reuse earlier questions to
  //    still honour the requested count (quiz stays clearly labelled).
  if (questions.length < count) {
    for (const item of [...reusedPool, ...reusedGeneric]) {
      if (questions.length >= count) break;
      if (reusedPool.includes(item)) pushBankItem(item);
      else pushGenericItem(item);
    }
  }

  return {
    questions: questions.slice(0, count),
    aiMetadata: {
      provider: PROVIDER,
      model: MODEL,
      source: PROVIDER,
      note: bankEntry
        ? 'Curated local question bank (no AI provider was available).'
        : 'Local study-method template (no AI provider was available; no facts about the topic were invented).',
      language,
    },
  };
}

module.exports = { generate, PROVIDER, MODEL, BANK, buildParametricPool };
