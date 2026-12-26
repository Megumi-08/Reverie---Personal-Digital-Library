import { safeStorageGet, safeStorageSet } from './safeBrowser';

const WEEKDAY_ROAST_INDEX_KEY = 'reverie_weekday_roast_idx_v1';
const WEEKEND_NOTIF_INDEX_KEY = 'reverie_weekend_notif_idx_v1';

export const WEEKDAY_LOCKOUT_ROASTS: readonly string[] = [
  "What's so hurry honey, did you forgot to make a day STREAK? BHAHAHAH. Come next weekend!",
  "Whoa there, slow down! The Streak Faded Wheel only clocks in on Saturdays and Sundays. Your missed day can nap till Saturday.",
  "Trying to spin on a weekday? Bold strategy. Almost as bold as skipping 2 minutes of reading yesterday!",
  "Plot twist: the wheel is closed Mon–Fri. Maybe open a book today so you don't need a Freeze next week?",
  "Ooh, somebody woke up panicking about a broken streak! Deep breaths, bestie—the wheel unlocks Saturday morning.",
  "Not you sprinting to the Reward Wheel like the streak police are chasing you. Come back on the weekend!",
  "Excuse me, VIP of Missed Days—the Streak Faded Wheel only spins on Sat & Sun. Until then, 2 minutes of reading is free!",
  "The wheel saw your weekday streak gap and went back to sleep. Check back Saturday & Sunday!",
  "Desperate times call for... reading 2 minutes a day! Seriously though, the spin opens Saturday & Sunday.",
  "Nice try, time traveler. Today is not Saturday or Sunday, and that Freeze wheel stays locked until the weekend!",
  "Your streak didn't vanish by accident, and the wheel isn't opening early either. See you on Saturday, sunshine!",
  "Knock knock. Who's there? Not the Streak Freeze wheel—it strictly works weekends only. Try reading a chapter today!",
  "A little birdie told me you missed a day and ran straight here. Cute! Wait for Saturday & Sunday.",
  "Error 404: Weekend Not Found. Your Streak Faded Wheel rewards are chilling till Saturday!",
  "Hold your horses, bookworm! You can't spin away a weekday slip until Saturday or Sunday rolls around.",
  "Breaking news: local reader tries to bribe a weekday wheel for a Streak Freeze. Verdict: Come back this weekend!",
  "It's a weekday! Instead of poking the locked wheel, how about 2 peaceful minutes with your book?",
  "Sarcasm mode on: sure, let me magically teleport you to Saturday... Nope, didn't work. Come back on the weekend!",
];

export interface WeekendNotificationCopy {
  title: string;
  body: string;
}

export const WEEKEND_SPIN_NOTIFICATIONS: readonly WeekendNotificationCopy[] = [
  {
    title: 'Hey cutie, Weekend Spin is live!',
    body: 'Hey cutie you got a chance to get a Streak Freeze card and bring back your unstreakable day into streak!',
  },
  {
    title: 'Weekend Rescue Mission Ready',
    body: "Did a busy weekday wreck your streak? Spin the Weekend Wheel before I pretend I didn't notice!",
  },
  {
    title: 'Freeze Card Delivery!',
    body: "It's the weekend, bestie! Come claim your free Faded Wheel spin before Monday steals your excuses.",
  },
  {
    title: 'Don’t ghost your Streak today',
    body: "Look who survived the week! Grab your free Weekend Spin and stock up on Streak Freeze cards.",
  },
  {
    title: 'Psst... Free Streak Insurance!',
    body: 'Why cry over a broken streak later when you can spin for a Streak Freeze right now? Weekend wheel is open!',
  },
  {
    title: 'Your Calendar is watching...',
    body: 'One quick weekend spin could save a whole missed day. Go on, treat your reading streak!',
  },
  {
    title: 'Weekend Wheel = Zero Regrets',
    body: 'Miss a reading day lately? Spin the Streak Faded Wheel now and freeze-patch that gap like a pro!',
  },
  {
    title: 'Look alive, Bookworm!',
    body: "It's Sat/Sun! Your free Streak Freeze spin is waiting in Statistics—don't leave it hanging like your unread chapters.",
  },
  {
    title: 'A Wild Freeze Spin Appeared!',
    body: "Even legends slip up sometimes. Grab a free Streak Freeze from today's Weekend Wheel!",
  },
  {
    title: 'Friendly Threat From Your Streak',
    body: 'Spin the Weekend Wheel today or spend Monday staring at a tragic Day 1 streak. Your call, cutie!',
  },
  {
    title: 'Weekend Vibes & Frozen Days',
    body: 'Up to ×5 Streak Freeze cards are hiding in today’s Faded Wheel. Take your free weekend spin!',
  },
  {
    title: 'No Excuses Weekend',
    body: "It takes 3 seconds to spin and win a Streak Freeze. Even your coffee takes longer than that!",
  },
  {
    title: 'Patch That Missed Day!',
    body: 'That lonely dot on your calendar wants a snowflake badge. Spin the Weekend Wheel and rescue your streak!',
  },
  {
    title: 'Streak Guardian Calling...',
    body: "Hey superstar! Your Saturday/Sunday reward spin is unlocked in Statistics. Come grab a Streak Freeze!",
  },
  {
    title: 'Because Life Happens...',
    body: "Forgot to read for 2 minutes this week? Spin today's Weekend Wheel and pretend it never happened!",
  },
  {
    title: 'Sweet Weekend Bonus Unlocked',
    body: 'Hey reader, your free Faded Wheel spin is hot and ready—win Streak Freeze tokens before midnight!',
  },
  {
    title: 'Your Streak Needs Armor!',
    body: 'Protect your hard-earned reading streak with a free Weekend Spin in Statistics right now.',
  },
  {
    title: 'Last Chance Before Tomorrow!',
    body: "Weekend spins don't wait forever! Pop into Statistics and claim your free Streak Freeze roll today.",
  },
];

function nextCycledIndex(storageKey: string, length: number): number {
  const raw = safeStorageGet('local', storageKey);
  const prevIdx = raw !== null ? Number.parseInt(raw, 10) : -1;
  const nextIdx =
    Number.isFinite(prevIdx) && prevIdx >= 0 ? (prevIdx + 1) % length : 0;
  safeStorageSet('local', storageKey, String(nextIdx));
  return nextIdx;
}

export function getNextWeekdayRoast(): string {
  const idx = nextCycledIndex(WEEKDAY_ROAST_INDEX_KEY, WEEKDAY_LOCKOUT_ROASTS.length);
  return WEEKDAY_LOCKOUT_ROASTS[idx];
}

export function getNextWeekendNotification(): WeekendNotificationCopy {
  const idx = nextCycledIndex(WEEKEND_NOTIF_INDEX_KEY, WEEKEND_SPIN_NOTIFICATIONS.length);
  return WEEKEND_SPIN_NOTIFICATIONS[idx];
}
