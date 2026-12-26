// Generates rich readable content for our pre-loaded classic books if no uploaded PDF/EPUB binary is attached.

export interface SampleChapter {
  title: string;
  content: string[];
}

export const SAMPLE_BOOK_CONTENTS: Record<string, { title: string; author: string; chapters: SampleChapter[] }> = {
  'book-metamorphosis': {
    title: 'The Metamorphosis',
    author: 'Franz Kafka',
    chapters: [
      {
        title: 'Chapter I: The Transformation',
        content: [
          `One morning, when Gregor Samsa woke from troubled dreams, he found himself transformed in his bed into a horrible vermin. He lay on his armour-like back, and if he lifted his head a little he could see his brown belly, slightly domed and divided by arches into stiff sections.`,
          `The bedding was hardly able to cover it and seemed ready to slide off any moment. His many legs, pitifully thin compared with the size of the rest of him, waved helplessly before his eyes.`,
          `"What's happened to me?" he thought. It wasn't a dream. His room, a proper human room although a little too small, lay peacefully between its four familiar walls.`,
          `Above the table where a collection of textile samples was unpacked and spread out—Samsa was a commercial traveller—there hung a picture that he had recently cut out of an illustrated magazine and housed in a nice, gilded frame.`,
          `Gregor then turned to look out the window at the dull weather. Drops of rain could be heard hitting the pane, which made him feel quite sad. "How about if I sleep a little bit longer and forget all this foolishness," he thought, but that was something he was unable to do because he was used to sleeping on his right side, and in his present state he couldn't get himself into that position.`,
        ],
      },
      {
        title: 'Chapter II: Under the Sofa',
        content: [
          `It was not until it was getting dark that evening that Gregor awoke from his deep, fainting-like sleep. He would have woken soon anyway as he felt rested and refreshed, but it felt to him as if a hurried step and a cautious closing of the door leading to the hall had woken him.`,
          `The light from the electric street lamps shone pale here and there on the ceiling and the upper parts of the furniture, but down where Gregor lay it was dark. Sluggishly, and groping with his feelers, he pushed himself towards the door.`,
          `He discovered that his sister Grete had left him a bowl of fresh milk with small slices of white bread floating in it. He almost laughed with joy, as he was even hungrier than he had been in the morning, and immediately dipped his head into the milk, almost up to his eyes.`,
        ],
      },
      {
        title: 'Chapter III: The Lodgers & Violin',
        content: [
          `Gregor's serious injury, from which he suffered for over a month—the apple remained embedded in his flesh as a visible reminder since no one dared to remove it—seemed to have reminded even his father that Gregor was a member of the family, despite his present unfortunate and repulsive shape.`,
          `One evening, the violin sounded from the kitchen. The lodgers had already finished their supper, the middle one had pulled out a newspaper and given a page to the other two, and they were reading and smoking together.`,
          `Gregor was drawn irresistibly forward by the music. Could he be a beast if music could move him so? It seemed to him that he was being shown the way to the unknown nourishment he had been longing for.`,
        ],
      },
    ],
  },
  'book-atomic-habits': {
    title: 'Atomic Habits',
    author: 'James Clear',
    chapters: [
      {
        title: '1. The Surprising Power of Atomic Habits',
        content: [
          `It is so easy to overestimate the importance of one defining moment and underestimate the value of making small improvements on a daily basis. Too often, we convince ourselves that massive success requires massive action.`,
          `Meanwhile, improving by 1 percent isn't particularly notable—sometimes it isn't even noticeable—but it can be far more meaningful, especially in the long run. The difference a tiny improvement can make over time is surprising.`,
          `Habits are the compound interest of self-improvement. The same way that money multiplies through compound interest, the effects of your habits multiply as you repeat them. They seem to make little difference on any given day, and yet the impact they deliver over the months and years can be enormous.`,
        ],
      },
      {
        title: '2. How Your Habits Shape Your Identity',
        content: [
          `Changing our habits is challenging for two reasons: (1) we try to change the wrong thing and (2) we try to change our habits in the wrong way.`,
          `The first layer is changing your outcomes. This level is concerned with changing your results: losing weight, publishing a book, winning a championship.`,
          `The second layer is changing your process. This level is concerned with changing your habits and systems: implementing a new routine at the gym, decluttering your desk for better workflow.`,
          `The third and deepest layer is changing your identity. This level is concerned with changing your beliefs: your worldview, your self-image, your judgments about yourself and others.`,
        ],
      },
    ],
  },
  'book-1984': {
    title: '1984',
    author: 'George Orwell',
    chapters: [
      {
        title: 'Part 1, Chapter 1',
        content: [
          `It was a bright cold day in April, and the clocks were striking thirteen. Winston Smith, his chin nuzzled into his breast in an effort to escape the vile wind, slipped quickly through the glass doors of Victory Mansions, though not quickly enough to prevent a swirl of gritty dust from entering along with him.`,
          `The hallway smelt of boiled cabbage and old rag mats. At one end of it a coloured poster, too large for indoor display, had been tacked to the wall. It depicted simply an enormous face, more than a meter wide: the face of a man of about forty-five, with a heavy black moustache and ruggedly handsome features.`,
          `Winston made for the stairs. It was no use trying the lift. Even at the best of times it was seldom working, and at present the electric current was cut off during daylight hours. It was part of the economy drive in preparation for Hate Week.`,
        ],
      },
    ],
  },
  'book-white-nights': {
    title: 'White Nights',
    author: 'Fyodor Dostoevsky',
    chapters: [
      {
        title: 'First Night: A Sentimental Story',
        content: [
          `It was a wonderful night, such a night as is only possible when we are young, dear reader. The sky was so starry, so bright that, looking at it, one could not help asking oneself whether ill-humoured and capricious people could really live under such a sky.`,
          `From early morning I had been oppressed by a strange despondency. It suddenly seemed to me that I, the solitary one, was being forsaken by the whole world, and that everyone was turning away from me.`,
          `I walked along, singing, for when I am happy I invariably hum to myself, like every man who has neither friends nor acquaintances, and who in a joyful moment has no one to share his joy with. Suddenly a most unexpected adventure befell me.`,
          `Beside the embankment railing stood a woman with her elbows leaning upon it; she appeared to be looking with great attention at the turbid water of the canal. She was wearing a very charming yellow hat and a coquettish little black mantle.`,
        ],
      },
      {
        title: 'Second Night: Nastenka’s History',
        content: [
          `"Well, so you are here!" she said, smiling and giving me both her hands. "I have been waiting for you for two hours. I was so afraid you wouldn't come."`,
          `"Listen, Nastenka," I said, "do you know who I am? I am a dreamer; I have so little real life that I look upon such moments as this now, as so rare, that I cannot help reliving these moments in my dreams."`,
          `"Do you know," she began, "I have an old blind grandmother who pins my dress to hers with a pin so that I can't move away without her knowing it! But one day, a lodger came to our house..."`,
        ],
      },
      {
        title: 'Third Night: Waiting by the Canal',
        content: [
          `Today was a gloomy, rainy day without a gleam of sunshine, like my future old age. Such strange thoughts are weighing on my mind, such dark questions are puzzling me.`,
          `We met at ten o'clock as usual. She was pale, her eyes were shining with a nervous light. She kept listening, watching every pedestrian that walked along the embankment.`,
          `"He has not come," she said with a trembling voice. "Why hasn't he written? It is so easy to send a letter, just two lines: 'I am here, I have not forgotten you'..."`,
        ],
      },
      {
        title: 'Fourth Night & Morning: The Epiphany',
        content: [
          `"It is all over!" she cried, "he will not come, he has forgotten me! Oh, why do I love him so much when you are so good, so noble to me?"`,
          `"Nastenka," I cried, unable to restrain myself, "I love you! If he does not come, let me love you for the rest of my days, let me be your protector, your devoted servant!"`,
          `My God, a whole moment of happiness! Is that too little, even for the whole of a man's life?`,
        ],
      },
    ],
  },
};
