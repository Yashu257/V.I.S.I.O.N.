"""Structured think-step helper - part of the universal core, usable by all
assistants. Instead of one direct call, the brain is walked through:
  1. BREAK DOWN  - split the question into sub-problems (done by the brain)
  2. SOLVE       - answer each sub-problem (done by the brain)
  3. COMBINE     - assemble the final answer (done by the brain)
The prompts are built here; any Brain (local model) executes them.
With no brain (brain=None), returns the plan skeleton only - useful for tests.
"""

BREAK_DOWN_PROMPT = (
    "Break the following question into 2 to 4 smaller sub-problems that, solved "
    "in order, answer the whole question. Reply with only the numbered list of "
    "sub-problems, nothing else.\n\nQuestion: {q}"
)
SOLVE_PROMPT = (
    "Solve this one sub-problem briefly and correctly, in 1 to 3 sentences.\n\n"
    "Sub-problem: {sub}\nOverall question for context: {q}"
)
COMBINE_PROMPT = (
    "Using the solved sub-problems below, give the final answer to the question. "
    "Be clear, short, and speak directly to the person.\n\nQuestion: {q}\n\n{parts}"
)


def think_steps(brain, system_prompt, question):
    """Run the 3-stage structured reasoning with any Brain.
    Returns {"sub_problems": [...], "solutions": [...], "answer": str}"""
    raw = brain.generate(system_prompt, BREAK_DOWN_PROMPT.format(q=question))
    subs = []
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        # strip leading numbering like '1.' / '2)'
        cleaned = line.lstrip("0123456789.)- ").strip()
        if cleaned:
            subs.append(cleaned)
    if not subs:
        subs = [question]

    solutions = []
    for sub in subs:
        sol = brain.generate(system_prompt, SOLVE_PROMPT.format(sub=sub, q=question))
        solutions.append(sol)

    parts = "\n".join(f"- {s}: {sol}" for s, sol in zip(subs, solutions))
    answer = brain.generate(system_prompt, COMBINE_PROMPT.format(q=question, parts=parts))
    return {"sub_problems": subs, "solutions": solutions, "answer": answer}


def plan_only(question):
    """The reasoning skeleton without a brain - for tests and debugging."""
    return {
        "question": question,
        "stages": ["break_down", "solve_each", "combine"],
        "note": "Pass a Brain to think_steps() to execute this plan.",
    }
