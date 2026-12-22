"""Starter file for the Python for Beginners mini-project."""

from random import randint


def main():
    secret = randint(1, 10)
    print("Guess a number from 1 to 10.")

    # TODO: Read a guess, handle invalid input, and repeat until correct.
    # Compare each valid guess with the secret, and give a hint if it differs.


if __name__ == "__main__":
    main()
