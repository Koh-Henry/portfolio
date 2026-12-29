import { allCurly } from '../lib/curly';

export const site: {
  name: string;
  description: string;
  email: string;
  github: string;
  linkedin: string | null;
  source: string;
  greeting: string[];
  seeking: string;
  facts: { label: string; text: string }[];
} = allCurly({
  name: 'Henry Koh',
  description: 'Software developer studying data science and CS at U of T. Projects, experience and resume.',
  email: 'henryybkoh@gmail.com',
  github: 'https://github.com/Koh-Henry',
  linkedin: 'https://www.linkedin.com/in/henry-koh-9b42743b7/',
  source: 'https://github.com/Koh-Henry/portfolio',
  greeting: ["Hi, I'm Henry.", 'Software developer', 'Data science and CS at U of T'],
  seeking: 'Looking for a software engineering internship for summer 2027.',
  facts: [
    {
      label: 'Education',
      text: 'University of Toronto, Honours BSc, expected May 2029. Data Science Specialist, Computer Science major, Mathematics minor. GPA 4.0.',
    },
    { label: 'Languages', text: 'Python, Java, C#, C++, TypeScript, JavaScript, SQL, R' },
    { label: 'Frameworks', text: 'Django, React, Next.js, Node.js, .NET, Flask, Redux' },
    { label: 'Tools', text: 'PostgreSQL, Valkey, Git, Docker, GitHub Actions, Linux' },
    { label: 'I speak', text: 'English and Korean' },
  ],
});
