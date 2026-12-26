"""Original short courses. Each lesson has teaching notes, an exercise and a quiz."""

CATEGORIES = {
    "python-programming": ("Python Programming", "Write Python programs and work with data."),
    "web-development": ("Web Development", "Build accessible web pages and browser applications."),
    "databases": ("Databases", "Query relational data and design reliable schemas."),
    "software-engineering": ("Software Engineering", "Manage changes and test software systematically."),
    "application-security": ("Application Security", "Build defensive habits for secure web applications."),
}

# Lesson tuple: title, three teaching points, exercise, answer, question, choices, correct index.
COURSES = [
    ("python-foundations", "Python Foundations", "python-programming", "Beginner", "No programming experience required.",
     "https://docs.python.org/3/tutorial/", [
        ("Values and expressions", [
            "A variable name refers to a value. Assignment binds a name to the result of an expression.",
            "Integers represent whole numbers. Strings represent text. The plus operator adds numbers or joins strings of the same type.",
            "Use print to inspect a result. Convert text with int only when the text represents a valid integer."
        ], "What does 3 + 4 * 2 evaluate to?", "11, because multiplication runs before addition.",
         "What does 3 + 4 * 2 evaluate to?", ["11", "14", "10"], 0),
        ("Decisions and loops", [
            "An if statement runs its indented block when its condition is truthy. An else block handles the alternative.",
            "A for loop visits items in an iterable. range with a stop value starts at zero and excludes the stop.",
            "A while loop repeats while its condition is true. Update the condition so the loop can finish."
        ], "List the values produced by range(3).", "0, 1 and 2.",
         "Which values does range(3) produce?", ["1, 2, 3", "0, 1, 2", "0, 1, 2, 3"], 1),
        ("Functions and collections", [
            "A function defined with def groups reusable behavior. Parameters receive values when the function is called.",
            "A list is an ordered mutable collection. A dictionary maps unique keys to values and can be queried with get.",
            "Return sends a result to the caller. Test a function with an ordinary input and an empty collection."
        ], "Write a function that returns the sum of a list. What should an empty list return?",
         "Use sum(items). An empty list sums to zero.",
         "Which statement sends a value back to the caller?", ["print", "return", "break"], 1),
    ]),
    ("python-data-analysis", "Python Data Analysis", "python-programming", "Intermediate", "Know Python loops, functions and dictionaries.",
     "https://docs.python.org/3/library/csv.html", [
        ("Read and validate CSV", [
            "A CSV file contains rows of fields. Use csv.DictReader to map header names to values.",
            "Open text files with newline set to the empty string and an explicit encoding such as UTF eight.",
            "Check required headers before processing rows. Convert numeric fields explicitly and record rows that fail validation."
        ], "A file has headers product and revenue. Is a required date column available?",
         "No. Reject the file or request the missing date column.",
         "What does DictReader use as dictionary keys by default?", ["Row numbers", "Header names", "Numeric totals"], 1),
        ("Group and summarize", [
            "Choose a grouping key such as product. Keep a running total for each key in a dictionary.",
            "The dictionary get method can supply zero for a key that is not yet present.",
            "Compare the sum of group totals with the sum of accepted input values. Report rejected rows separately."
        ], "Tea has values 12 and 8. Coffee has value 5. Calculate the group totals.",
         "Tea is 20, coffee is 5, and the grand total is 25.",
         "What is the total for Tea with values 12 and 8?", ["16", "20", "25"], 1),
        ("Report findings responsibly", [
            "A mean is the sum divided by the count. A median is the middle of sorted values, or the mean of the two middle values.",
            "Missing data can change a conclusion. Record how many rows were excluded and why.",
            "Label units and the time period in a report. Avoid claiming that an observed association proves causation."
        ], "Find the median of 2, 4, 8 and 10.", "The median is 6, the mean of 4 and 8.",
         "Which measure uses the middle of sorted values?", ["Median", "Range", "Count"], 0),
    ]),
    ("accessible-html-css", "Accessible HTML and CSS", "web-development", "Beginner", "Basic computer and browser skills.",
     "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core", [
        ("Structure a page", [
            "HTML describes content and structure. Use headings in a logical hierarchy and paragraphs for prose.",
            "Use elements such as main, nav and footer to identify page regions. A link navigates to a destination.",
            "Give informative images meaningful alternative text. Decorative images can use an empty alt attribute."
        ], "Choose an element for a navigation region and describe an informative chart image.",
         "Use nav for navigation and describe the chart's main information in alt text or nearby text.",
         "Which element identifies a navigation region?", ["nav", "span", "strong"], 0),
        ("Style with the box model", [
            "CSS selectors target elements. Declarations set properties such as color and font size.",
            "The box model includes content, padding, border and margin. With border box sizing, declared width includes padding and border.",
            "Flexbox helps align items along an axis. Test the layout with narrow screens and zoom."
        ], "With border box sizing, does a 200 pixel width include padding?",
         "Yes. It includes padding and border, but excludes margin.",
         "Which space lies outside the border?", ["Padding", "Margin", "Content"], 1),
        ("Build accessible forms", [
            "Associate a label with each form control using a matching for and id pair or by nesting the control in its label.",
            "Use native buttons for actions. Ensure keyboard focus remains visible and the tab order follows the content.",
            "Explain validation errors in text and connect them to the relevant fields. Check contrast and test with a keyboard."
        ], "How can a label identify an input whose id is email?", "Set the label's for attribute to email.",
         "What should an accessible form error include?", ["Only a red border", "A text explanation", "A hidden tooltip only"], 1),
    ]),
    ("javascript-browser", "JavaScript in the Browser", "web-development", "Intermediate", "Know basic HTML and CSS.",
     "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Scripting", [
        ("Values and functions", [
            "Use const for a binding that will not be reassigned. Use let when reassignment is needed.",
            "A function accepts arguments and can return a result. Strict equality compares values without type coercion.",
            "Arrays store ordered values. Use map to produce a new array by transforming each item."
        ], "What is the result of mapping each value in [2, 3] to twice its value?",
         "[4, 6].", "Which operator checks strict equality?", ["=", "===", "=>"], 1),
        ("Respond to events", [
            "The document object model represents the page as nodes. querySelector returns the first matching element or null.",
            "Use addEventListener to register a callback for an event such as click or submit.",
            "Set textContent to display untrusted text without interpreting it as HTML. Check that a selected element exists first."
        ], "A search finds no matching element. What does querySelector return?", "It returns null.",
         "Which property displays plain text without parsing HTML?", ["innerHTML", "textContent", "outerHTML"], 1),
        ("Fetch and handle errors", [
            "Fetch returns a promise for a response. An HTTP error status does not by itself reject that promise.",
            "Check response.ok before reading JSON. Use await inside an async function to wait for a promise.",
            "Catch network and parsing errors. Show a useful error message and provide a retry when appropriate."
        ], "A response has status 404. Is response.ok true?", "No. Check the status and handle the missing resource.",
         "What should you check for an HTTP success?", ["response.ok", "response.length", "response.name"], 0),
    ]),
    ("sql-query-fundamentals", "SQL Query Fundamentals", "databases", "Beginner", "Basic familiarity with tables is helpful.",
     "https://www.postgresql.org/docs/current/tutorial.html", [
        ("Select and filter rows", [
            "A SELECT query chooses expressions from a table. FROM identifies the source table.",
            "WHERE filters rows using a condition. SQL uses IS NULL to test for missing values.",
            "ORDER BY sets result order. Without it, row order is not guaranteed."
        ], "Write a query selecting names from students whose score is at least 70.",
         "SELECT name FROM students WHERE score >= 70;",
         "How do you test whether a value is null?", ["= NULL", "IS NULL", "== NULL"], 1),
        ("Aggregate and group", [
            "COUNT star counts rows. COUNT of a column counts non-null values in that column.",
            "GROUP BY forms groups for aggregates such as SUM and AVG. HAVING filters groups after aggregation.",
            "For example, group sales by product and sum amount. Check whether null values need special handling."
        ], "A group has three rows, one with a null amount. What does COUNT(amount) return?", "2.",
         "Which clause filters groups after aggregation?", ["WHERE", "HAVING", "ORDER BY"], 1),
        ("Join related tables", [
            "An inner join returns matching rows from both inputs. An on clause describes the match.",
            "A left join retains every row on the left and fills unmatched right columns with null.",
            "A one to many join can repeat a left row. Check the join keys and expected row count."
        ], "Which join retains customers who have no orders?", "A left join from customers to orders.",
         "Which join retains unmatched rows from the left table?", ["Inner join", "Left join", "Cross join only"], 1),
    ]),
    ("relational-database-design", "Relational Database Design", "databases", "Intermediate", "Know basic SELECT queries and tables.",
     "https://www.postgresql.org/docs/current/ddl-constraints.html", [
        ("Keys and relationships", [
            "A primary key uniquely identifies each row and cannot be null.",
            "A foreign key references a key in another table and helps enforce referential integrity.",
            "For a many to many relationship, use a junction table with foreign keys to both parent tables."
        ], "Model students enrolled in many courses.", "Use an enrollments table with student and course foreign keys and a unique pair.",
         "What models a many to many relationship?", ["A junction table", "A repeated comma-separated field", "An unkeyed duplicate table"], 0),
        ("Normalize repeated facts", [
            "Store each fact in a suitable table. Repeating a customer's address on every order can cause inconsistent updates.",
            "Separate customers and orders and connect them by a key. Each order can reference its customer.",
            "Choose constraints for required values and uniqueness. Consider the actual business rules before adding them."
        ], "Why separate customers from orders?", "A customer fact can be updated once without changing every order.",
         "Which constraint prevents duplicate values in a column?", ["UNIQUE", "DEFAULT", "ORDER BY"], 0),
        ("Transactions and indexes", [
            "A transaction groups operations so they can commit or roll back together.",
            "An index can speed selected queries but uses storage and adds write overhead.",
            "Inspect query plans with EXPLAIN. Use representative data and measure before adding an index."
        ], "A transfer debits one account and credits another. Why use a transaction?",
         "Both changes should succeed together or be rolled back.",
         "What does ROLLBACK do to uncommitted changes?", ["Commits them", "Discards them", "Creates an index"], 1),
    ]),
    ("git-version-control", "Git Version Control", "software-engineering", "Beginner", "Basic command line navigation.",
     "https://git-scm.com/book/en/v2", [
        ("Track changes", [
            "A Git repository stores a history of commits. The working tree contains your checked out files.",
            "Use git status to inspect changes. git add stages selected content for the next commit.",
            "Use git commit with a clear message to record staged changes. Review the staged diff before committing."
        ], "Which command stages a file named notes.txt?", "git add notes.txt",
         "What does git add do?", ["Stages content", "Publishes a website", "Deletes history"], 0),
        ("Branches and merges", [
            "A branch is a movable reference to a commit. Create a branch for a focused change.",
            "A merge combines histories. Conflicts can occur when Git cannot reconcile edits automatically.",
            "Resolve conflicts by editing the affected files, testing the result and staging the resolution."
        ], "After resolving a merge conflict, what should you do before committing?",
         "Test the result and stage the resolved files.",
         "What can cause a merge conflict?", ["Incompatible edits", "A descriptive commit message", "A clean working tree alone"], 0),
        ("Share work safely", [
            "A remote is a named repository URL. git fetch downloads remote refs without merging them into your current branch.",
            "git push sends local commits to a remote when permitted. Review changes before sharing.",
            "Keep secrets out of commits. If a secret is exposed, revoke or rotate it and follow your incident process."
        ], "Does git fetch automatically merge changes into your branch?", "No. It updates remote tracking refs.",
         "Which command downloads remote refs?", ["git fetch", "git add", "git commit"], 0),
    ]),
    ("software-testing-fundamentals", "Software Testing Fundamentals", "software-engineering", "Intermediate", "Know basic Python functions.",
     "https://docs.python.org/3/library/unittest.html", [
        ("Design useful tests", [
            "A test specifies an input, an action and an expected result.",
            "Include normal cases, boundary values and invalid inputs. Give tests names that describe the behavior.",
            "A unit test isolates a small behavior. Integration tests check interactions between components."
        ], "For a function accepting ages 18 through 65, name boundary tests.",
         "Test 17, 18, 65 and 66, checking acceptance and rejection.",
         "Which is a boundary test for a minimum age of 18?", ["18", "40 only", "A random string only"], 0),
        ("Write assertions", [
            "Python unittest provides TestCase and assertion methods such as assertEqual.",
            "A setUp method prepares a fresh fixture for each test. Clean up resources after use.",
            "An assertion should check observable behavior. Use assertRaises when an exception is expected."
        ], "Which assertion checks that a function raises ValueError?", "Use with self.assertRaises(ValueError).",
         "Which unittest method compares two values for equality?", ["assertEqual", "assertPrint", "assertRun"], 0),
        ("Diagnose failures", [
            "Read the failing assertion and compare expected with actual values. Reproduce the smallest failing case.",
            "Determine whether the implementation or the expectation is wrong before changing either.",
            "Add a regression test for the corrected behavior and run the surrounding suite."
        ], "A test passes alone but fails in a suite. What should you inspect?", "Look for shared mutable state or missing cleanup.",
         "What is a regression test intended to catch?", ["A previously fixed defect returning", "A file name change only", "Every possible defect"], 0),
    ]),
    ("web-security-foundations", "Web Security Foundations", "application-security", "Beginner", "Basic familiarity with websites.",
     "https://top10.owasp.org/", [
        ("Understand trust boundaries", [
            "A trust boundary is a point where data crosses between components with different trust levels.",
            "Validate inputs on the server even when the browser also validates them.",
            "Authentication establishes identity. Authorization determines which actions that identity may perform."
        ], "A signed in learner requests another learner's record. What must the server check?",
         "Check authorization for that specific record.",
         "What determines whether a user may access a record?", ["Authorization", "Page styling", "File extension"], 0),
        ("Protect credentials", [
            "Use a reputable authentication library and require secure transport for credentials.",
            "Store passwords using a suitable salted password hashing algorithm such as Argon2id through a maintained library.",
            "Use multifactor authentication where appropriate. Avoid logging passwords or session tokens."
        ], "Should a password be stored as plain text?", "No. Use a suitable salted password hash.",
         "Which practice helps protect stored passwords?", ["Plain text storage", "Salted password hashing", "Logging passwords"], 1),
        ("Handle content safely", [
            "Treat user supplied content as untrusted. Use context appropriate output encoding when rendering it.",
            "For plain text in the browser, prefer textContent. If rich HTML is required, use a maintained sanitizer.",
            "Keep dependencies updated and review security advisories. Test access controls with multiple user roles."
        ], "How should a comment be displayed as plain text in a browser?", "Assign it to textContent.",
         "Which is appropriate for rendering untrusted plain text?", ["textContent", "Unfiltered innerHTML", "An inline script"], 0),
    ]),
    ("secure-web-application-practices", "Secure Web Application Practices", "application-security", "Intermediate", "Know HTTP basics and web application architecture.",
     "https://cheatsheetseries.owasp.org/Index.html", [
        ("Enforce access control", [
            "Deny access by default. Check permissions on the server for every protected operation.",
            "Apply object level checks so a user cannot access another user's resources merely by changing an identifier.",
            "Write tests for allowed and denied requests across roles and ownership boundaries."
        ], "A learner changes a document identifier in a request. What should happen?",
         "The server checks ownership or enrollment and denies access if unauthorized.",
         "Where must authorization be enforced?", ["Only in the browser", "On the server", "Only in a stylesheet"], 1),
        ("Protect sessions and secrets", [
            "Use secure, HTTP only cookies for session identifiers when using cookie based sessions. Set an appropriate SameSite policy.",
            "Invalidate sessions on logout and use expiration policies. Protect state changing requests against cross site request forgery.",
            "Keep application secrets in a server side secret store or environment. Rotate exposed secrets and review logs."
        ], "Should an API secret be embedded in a public browser bundle?", "No. Keep it on the server.",
         "Which cookie attribute prevents JavaScript from reading the cookie?", ["HttpOnly", "Domain", "Path"], 0),
        ("Review secure delivery", [
            "Use parameterized database queries to keep data separate from SQL syntax.",
            "Encode output for its rendering context and sanitize allowed rich HTML with a maintained library.",
            "Record security relevant events without secrets. Review dependencies and test fixes before release."
        ], "How should an application pass user input to a SQL query?", "Use bound query parameters.",
         "What separates SQL data from query syntax?", ["String concatenation", "Bound parameters", "Changing the font"], 1),
    ]),
]
