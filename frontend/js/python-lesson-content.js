const pythonLessonArticles = {
  '0-1': [
    ['Set up and run your first program', 'Install Python 3 or use an online editor. Run a short program with print() and change its output to check your setup.'],
    ['Learn the building blocks', 'Work with numbers and strings, compare values, and use conditions and loops to make decisions and repeat tasks.'],
    ['Put the pieces together', 'Write reusable functions, build a small game, and then explore classes, packages, and exception handling.']
  ],
  '8-1': [
    ['Modules', 'A module is a Python file that contains code you can import. For example, import math gives you access to functions such as math.sqrt().'],
    ['Packages', 'A package groups related modules under a shared import name. A regular package has an __init__.py file, while namespace packages can work without one.'],
    ['Try it', 'Save a function in helpers.py. In another file in the same folder, import helpers and call your function.']
  ]
};

const pythonLessonQuizzes = {
  '2-4': [
    ['What type is the value 3.5?', ['int', 'float', 'str'], 1],
    ['What does len("Python") return?', ['5', '6', '7'], 1],
    ['Which expression converts the string "42" to an integer?', ['str("42")', 'int("42")', 'float("42")'], 1]
  ],
  '3-2': [
    ['Which operator checks whether two values are equal?', ['=', '==', '!='], 1],
    ['What does 3 < 5 < 7 evaluate to?', ['True', 'False', 'A syntax error'], 0],
    ['When is x != 0 true?', ['When x is zero', 'When x is different from zero', 'When x is negative only'], 1]
  ],
  '9-1': [
    ['Which block handles a matching exception?', ['try', 'except', 'finally'], 1],
    ['What exception does int("hello") raise?', ['ValueError', 'IndexError', 'ZeroDivisionError'], 0],
    ['Which block runs for cleanup whether or not an exception occurs?', ['except', 'else', 'finally'], 2]
  ]
};
