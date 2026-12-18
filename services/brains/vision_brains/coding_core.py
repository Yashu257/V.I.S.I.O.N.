"""Coding knowledge helpers that work WITHOUT any LLM - pure stdlib, local.

1. explain_error(text): lookup for common error messages, plain-words cause + fix.
2. analyse_snippet(code): safe static look at a code snippet (it is parsed with
   ast for Python, never executed): counts functions/classes, and flags obvious
   issues - hardcoded passwords, eval(), TODO comments, very long functions.
"""
import ast
import re

ERROR_GUIDE = [
    ("indexerror", "The code used a list position that does not exist. Indexes start at 0, so a list of 3 items has indexes 0, 1, 2 only. Check len() before indexing."),
    ("nameerror", "A variable or name was used before it was created, or its spelling/case differs from where it was defined. Python names are case-sensitive."),
    ("syntaxerror", "The code breaks Python's grammar rules - commonly a missing colon, bracket, or quote, often on the line just above the one reported."),
    ("indentationerror", "Lines are not indented consistently. Use the same number of spaces (convention: 4) for every line in the same block, and never mix tabs and spaces."),
    ("typeerror", "An operation was used on the wrong type of value - for example adding a string and a number together. Convert types explicitly, e.g. int('5')."),
    ("valueerror", "The value has the right type but an unsuitable content - for example int('abc'). Check the actual data before converting."),
    ("keyerror", "The code asked a dictionary for a key that is not in it. Use dict.get(key, default) when a key might be missing."),
    ("modulenotfounderror", "Python cannot find the module being imported. It may not be installed, or the name may be misspelled. Install it in the same environment you run the code in."),
    ("filenotfounderror", "The program tried to open a file at a path that does not exist. Check the spelling, the folder, and whether the path is relative to where the program is run from."),
    ("zerodivisionerror", "The code divided by zero, which is undefined. Guard the division: check the divisor is not zero first."),
    ("attributeerror", "The code used a method or attribute that the object does not have - often because the variable holds a different type than expected (for example None). Print the value and its type to inspect."),
    ("recursionerror", "A recursive function called itself too many times without reaching its base case. Check that the base case exists and that each call moves towards it."),
]


def explain_error(text):
    """Return a plain-words explanation for a known error, or None."""
    low = text.lower()
    for key, explanation in ERROR_GUIDE:
        if key in low:
            return explanation
    return None


_SECRET_RE = re.compile(r"(password|passwd|secret|api[_-]?key|token)\s*=\s*['\"][^'\"]+['\"]", re.I)


def analyse_snippet(code):
    """Static, non-executing analysis of a Python snippet.
    Returns a dict: functions, classes, lines, issues[list of strings]."""
    issues = []
    result = {"functions": 0, "classes": 0, "lines": len(code.splitlines()), "issues": issues}
    if _SECRET_RE.search(code):
        issues.append("Possible hardcoded secret (password/token/api key assigned a literal value). Move secrets out of code into environment variables or a secure vault.")
    if re.search(r"\beval\s*\(", code):
        issues.append("Uses eval() - dangerous on untrusted input; prefer a safe parser or explicit logic.")
    if re.search(r"\bexec\s*\(", code):
        issues.append("Uses exec() - executes arbitrary code as text; avoid unless there is no alternative.")
    for i, line in enumerate(code.splitlines(), 1):
        if "TODO" in line or "FIXME" in line:
            issues.append(f"Line {i}: leftover TODO/FIXME marker.")
    try:
        tree = ast.parse(code)
    except SyntaxError as e:
        issues.append(f"Syntax error: line {e.lineno}: {e.msg}")
        return result
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            result["functions"] += 1
            span = (node.end_lineno or node.lineno) - node.lineno + 1
            if span > 50:
                issues.append(f"Function '{node.name}' is very long ({span} lines) - consider splitting it.")
        elif isinstance(node, ast.ClassDef):
            result["classes"] += 1
    return result
