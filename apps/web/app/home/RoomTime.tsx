'use client';

import { useEffect, useState } from 'react';
import { listTime } from '../room-talk';

// THE TIME BESIDE A ROOM, ON THE READER'S OWN CLOCK. The page is drawn on a server that does not
// know what time it is where the reader is, so this is filled in once the page is in their hands.
export function RoomTime({ at }: { at: string }) {
  const [text, setText] = useState('');
  useEffect(() => setText(listTime(at, new Date())), [at]);
  return (
    <time className="rooms-row__time" dateTime={at}>
      {text}
    </time>
  );
}
