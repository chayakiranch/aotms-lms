"""Original worked examples for the catalogue lessons."""
EXAMPLES = {
    "python-foundations": [
        "Suppose tickets is 3 and price is 4. The expression tickets times price gives 12. Store that result in total and print it.",
        "Imagine a list of temperatures 18, 25 and 31. A for loop can visit each value and an if condition can count values above 25. Only 31 qualifies.",
        "A function called average can take a list of numbers. For a nonempty list, divide its sum by its length. Decide explicitly how to handle an empty list before dividing.",
    ],
    "python-data-analysis": [
        "Consider a sales file with product and revenue headers. The row Tea,12.5 has a numeric revenue after conversion. A row with revenue unknown should be recorded as invalid.",
        "Start with an empty dictionary. After Tea 12, Coffee 5 and Tea 8, the totals are Tea 20 and Coffee 5. Their sum is 25.",
        "For values 2, 4, 8 and 10, the mean is 6 and the median is 6. If one value was excluded, report that exclusion alongside the summary.",
    ],
    "accessible-html-css": [
        "A page about a library can have a main heading, a navigation region and a main content region. An image of opening hours needs equivalent text describing those hours.",
        "A card with a width of 200 pixels, padding of 10 pixels and a 2 pixel border uses 224 pixels with content box sizing. Border box sizing keeps the border and padding inside the 200 pixels.",
        "For an email input with the id email, use a label whose for attribute is email. When validation fails, show an error message and connect it with aria-describedby.",
    ],
    "javascript-browser": [
        "Map the array 2, 3 through a function that doubles each value. The new array contains 4 and 6. The original array remains 2 and 3.",
        "Select a button and register a click listener. In the callback, update a status element with textContent. If the button is missing, avoid registering the listener.",
        "Suppose a fetch returns status 404. The promise can still resolve to a response. Check response.ok and show a missing resource message before attempting normal rendering.",
    ],
    "sql-query-fundamentals": [
        "A students table contains Ada with score 75 and Ben with score 62. Filtering for score at least 70 returns Ada. Add order by name if a stable alphabetical order is required.",
        "A sales table has Tea amounts 12 and 8 and Coffee amount 5. Grouping by product and summing amount returns Tea 20 and Coffee 5.",
        "Customers 1 and 2 exist, but only customer 1 has an order. A left join from customers to orders retains customer 2 with null order fields.",
    ],
    "relational-database-design": [
        "A student can take several courses and a course can have several students. An enrollments table can hold student_id and course_id as foreign keys, with a unique pair.",
        "If a customer places three orders, storing the address on each order creates three copies. A customer table with a key allows each order to refer to the same customer record.",
        "A transfer subtracts 10 from one balance and adds 10 to another. Put both updates in one transaction. If the second update fails, roll back the transaction.",
    ],
    "git-version-control": [
        "After editing notes.txt, run git status. Stage it with git add notes.txt. Review the staged diff and record it with git commit and a descriptive message.",
        "Create a branch for a documentation change. If two branches edit the same line differently, inspect both versions, choose the intended text and stage the resolution.",
        "Run git fetch to update remote tracking references. Inspect the incoming commits before merging. Push your own commits only after checking that no secrets are included.",
    ],
    "software-testing-fundamentals": [
        "A function accepts ages from 18 to 65 inclusive. Test 17 and 66 as rejected values, and 18 and 65 as accepted values. Each test should assert the expected result.",
        "For a function that rejects an empty string with ValueError, use assertRaises with ValueError. Also test a valid nonempty string with assertEqual.",
        "A test expects a total of 20 but receives 12. Reproduce the input 12 and 8, inspect the calculation and add a regression test after correcting the implementation.",
    ],
    "web-security-foundations": [
        "A signed in learner requests a course document. The server checks the learner's enrollment for that course before returning the document. A valid login alone is insufficient.",
        "A service should use a maintained password hashing library with a unique salt per password. During login, verify the supplied password using the library's verification function.",
        "A learner submits a comment containing angle brackets. If the interface intends plain text, assign the comment to textContent. The browser displays the characters as text.",
    ],
    "secure-web-application-practices": [
        "A request asks for document 42. Look up the requesting user's permission for document 42 on the server. Return a denial when the permission check fails.",
        "A session cookie can use Secure and HttpOnly attributes and an appropriate SameSite policy. On logout, invalidate the server session and expire the cookie.",
        "A search query accepts a product name. Pass the name as a bound parameter to a prepared query. Keep the SQL statement structure separate from the supplied value.",
    ],
}
