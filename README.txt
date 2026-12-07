TASK FLOW HELPER FOR PR.SOCIAL
==============================

What it does
------------
Open pr.social/tasks on your phone and leave it. The helper starts on its own
and keeps doing the loop:

1. It opens the Type filter, chooses "Follows". If "Follows" is not there it
   chooses "Likes" instead.
2. It looks down the list for a "Follow on Instagram" card first, then for a
   "Like on Instagram" card.
   - If it finds one, it taps it and presses Start.
   - If neither is there, it refreshes the page every two seconds and looks
     again.
3. It opens the Instagram link, follows the profile (or likes the post), and
   waits until Instagram really shows it worked: the blue Follow turns into
   the grey "Following", the heart turns red.
4. It closes the Instagram tab, comes back to pr.social and presses
   "Check my follow" (or "Check my like"). From then on it presses that check
   button again every second, for as long as it takes, until pr.social says
   it is on review. If the card falls back to the Start button instead,
   it starts the task again and keeps going: that step never just ends.
5. The moment a "Next task" button appears it presses it and starts again —
   whether the check was accepted, the task reset, or the places were already
   taken.

It only needs two tabs while working: pr.social and one Instagram tab.

Special cases it handles by itself
----------------------------------
- "You have another task in progress"  -> presses "Open that task".
- "You already took this task"         -> closes the card and moves on. It
                                          never presses "Open My tasks".
- "Could not start the task"           -> closes the card and moves on.
- Instagram page has no Follow and no Like button -> it goes back and cancels
  that task ("Cancel task" then "Yes, cancel it"). It never presses
  "Keep the task".
- "Hourly limit reached" / "All places are taken" -> presses "Show other
  tasks" and moves on.
- Nothing at all happens for a minute -> it closes whatever is open and
  refreshes the page, then carries on by itself.
- YouTube tasks, comment tasks and any other kind of task are skipped.

Where the buttons are
---------------------
A small dark pill sits at the bottom-left of the pr.social page. It shows what
the helper is doing right now, with a Stop button. Tap Stop to pause, Start to
carry on. The Stop/Start button in the extension popup does the same thing.

While the helper is running it keeps the screen on, so the phone never dims or
locks in the middle of a task. Stopping it lets the screen sleep again.

The helper remembers that Stop was pressed, even after the page reloads.

Install (Kiwi on Android)
-------------------------
1. Unzip this folder somewhere on the phone if it is still a .zip.
2. Open kiwi://extensions in Kiwi.
3. Turn on "Developer mode".
4. Tap "Load unpacked" (or the plus button) and pick this folder.
5. Open pr.social/tasks in a tab and leave the phone on that tab.

If you change a file or install a new version, remove the old helper first,
then load the folder again. Reloading the pr.social tab picks up any change.

A note
------
The helper has to guess the page by what is written on it, because pr.social
and Instagram do not publish their page code. If either site changes its
buttons or wording, the helper can stop finding things. If that happens, take
a screenshot of the page and it can be taught the new wording.
