# Learner study

A short study to find out whether the [adaptive course](../README.md#learn-with-an-adaptive-course) helps and where it gets in the way.

## Who

Five to ten adults with little or no programming experience, ideally people considering a move into software. Tell them that their code goes to Google Gemini and that you will keep an anonymous report. Get their agreement before you quote them.

## Session, about 30 minutes

1. Ask what programming they have done before.
2. Open https://play.acreos.hivedale.com/learn in a fresh browser profile and let them turn on Gemini.
3. Let them work for 20 minutes. Don't explain the exercises. Note where they hesitate and anything they say.
4. Ask three questions. What did you learn? Did the follow-up fit your mistake? What was confusing?
5. Open **Progress** and choose **Download report**. Rename the file to `learner-01.json` and so on.

## What to report

Combine the `summary` objects from all reports:

- Number of learners and their background.
- `recovered` of `followUps`: follow-ups solved without help.
- `shortcuts` found by the hidden fields.
- `mastered` concepts per learner.
- The share of follow-ups whose `source` is `gemini`.

Give counts, such as "9 of 14 follow-ups", because percentages overstate a sample this small. Solving a follow-up minutes later shows short-term transfer. Don't present it as lasting learning.
