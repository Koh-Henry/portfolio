---
title: "Quercus Course Tracker"
summary: "A desktop app for every course's deadlines and grades."
card: "Course deadlines, team of five"
result: "Took its animations from 34 to 65 updates a second on my Windows laptop"
line: "Every deadline on one calendar. I built the tasks and animations, in a team of five."
part: "The personal tasks, their link to the calendar, and the app's animations"
with: "A team of five"
when: "Sep – Dec 2026"
stack: ["Java", "Swing", "JUnit 5"]
repo: "https://github.com/vitali-undex/CSC207_team-project"
order: 4
team: true
palette: { ground: "#BFDDF5", ink: "#0D1628", dot: "#FF7A1A", onDot: "#0D1628" }
hero:
  src: "../../assets/pictures/quercus-calendar.webp"
  alt: "The app's calendar for December 2026 with made-up courses. December 30 is open and shows a quiz above a personal task, Review for the midterm."
  focus: left
overview:
  - "Quercus is the University of Toronto's course website. This app reads a student's courses from it and puts every deadline on one calendar, next to their own tasks. It also works out current grades and collects announcements."
  - "We built it for CSC207, a software design course. The courses in the picture are made up."
shortHeadings:
  "Keeping features apart": "Separate features"
diagram:
  intro:
    - "Select any part, or follow the task in the picture."
  follow: "Follow one task"
  example: "One task, from the form to the calendar"
  start: tasks
  layers:
    - name: "Screens, in Swing"
      parts:
        - id: tpage
          label: "Tasks page"
          text: "A form for adding a task, and a table for ticking tasks off."
        - id: cpage
          label: "Calendar page"
          text: "Shows a month of deadlines and your own tasks. Pick a day to see the details."
        - id: clock
          label: "Animation clock"
          text: "Moves every animation on the same tick. Each one first had its own timer, and they fell out of step."
    - name: "Between screens and features"
      parts:
        - id: ctrl
          label: "Controllers"
          text: "Turn clicks and typed text into requests that a feature understands."
        - id: pres
          label: "Presenters"
          text: 'Turn a feature''s answer into text that''s ready to show, such as "Wed, Dec 30, 2026".'
        - id: vm
          label: "View models"
          text: "Hold what each screen is showing. When one changes, the screens watching it redraw."
    - name: "Features"
      parts:
        - id: tasks
          label: "My tasks"
          text: "Adds, ticks off and deletes tasks, and sorts them by due date."
        - id: dead
          label: "Deadlines"
          text: "Collects the assignments from every course and groups them by due date."
        - id: grades
          label: "Grades"
          text: "Works out a current grade from the weights in the course syllabus."
        - id: news
          label: "Announcements"
          text: "Lists posts from every course, newest first."
    - name: "Where data comes from"
      parts:
        - id: quercus
          label: "Quercus"
          text: "Reads courses, deadlines, marks and announcements with the student's own access token."
        - id: files
          label: "Saved files"
          text: "Keeps grading weights and the last deadlines. If Quercus stops answering, the calendar shows those and says when they last synced."
        - id: store
          label: "Task list"
          text: "Keeps your tasks in memory while the app is open."
    - name: "Core data, shared by features and data sources"
      parts:
        - id: task
          label: "Task"
          text: "A title, with an optional course and due date. It knows whether it's overdue."
        - id: course
          label: "Courses"
          text: "Courses, assignments and announcements in the app's own format, not Quercus's."
        - id: rules
          label: "Grading rules"
          text: "Syllabus rules, such as dropping the lowest mark, that can stack on top of each other."
  steps:
    - part: tpage
      title: "You add a task"
      text: 'You type "Review for the midterm", pick a course and December 30, and press Add task.'
    - part: ctrl
      title: "The form becomes a request"
      text: "The controller passes on the title, course and date. It knows nothing about the calendar."
    - part: tasks
      title: "The rules run"
      text: "An empty title is refused. A date that has already passed needs a yes from you first."
    - part: store
      title: "The task is stored"
      text: "It joins the task list, and the whole list comes back sorted by due date."
    - part: pres
      title: "Two places are updated"
      text: "The presenter updates the Tasks page, and a separate list made for the calendar."
    - part: cpage
      title: "It appears on December 30"
      text: "The calendar page sees its list change and redraws. The two features never called each other."
---

## What failed first

I set the animation timer to 16 ms, which should give about 60 frames a second. On Windows, page changes ran at about half that.

Windows normally wakes a program's timers every 15.6 ms. A 16 ms wait just misses one wake-up, so it has to wait for the next. I changed it to 12 ms, which fits inside one.

<table><caption>Timer ticks a second on my Windows laptop</caption>
<thead><tr><th scope="col">Timer</th><th scope="col">Java 11</th><th scope="col">Java 25</th></tr></thead>
<tbody><tr><td>16 ms</td><td>34</td><td>59</td></tr><tr><td>12 ms</td><td><b>65</b></td><td><b>78</b></td></tr></tbody></table>

The app is built for Java 11. Newer Java has finer timers, so it gains less, and it draws a few more frames than the animations need.

## Keeping features apart

The tasks I built had to appear on a teammate's calendar. If the two features called each other, a change to one could break the other.

So they never do. When a task changes, my code updates a small list made for the calendar, and the calendar page watches that list. A test by a teammate reads every file's imports and fails the build if a layer reaches somewhere it shouldn't.

The cost is a lot of small pieces. Viewing, adding, ticking off and deleting a task takes 44 files before any screen code.

## Limits

Tasks are only kept in memory, so they're gone when the app closes. The storage sits behind an interface, so saving them to a file wouldn't change the rest of the feature.

You also paste in your Quercus access token each time you open the app. It's never saved.

## Who built what

I led the personal tasks feature, connected it to the calendar and built the app's animations. My four teammates led the Quercus connection, calendar, grades and announcements.

![The tasks page I built, with a form for adding a task and a table of five made-up tasks, one ticked off](../../assets/pictures/quercus-tasks.webp)
