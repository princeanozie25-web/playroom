import type { RoomFace } from '../attention';
import { Face } from '../Face';
import { faceOf } from './room-rows';

// THE FACES BESIDE A ROOM'S NAME: up to four, in a small square. A room of one shows that one face
// at full size in the middle of the square, so a lone face is not a small thing in a wide space.
export function RoomFaces({ members }: { members: RoomFace[] }) {
  const shown = members.slice(0, 4);
  return (
    <span className="rooms-row__faces" aria-hidden="true">
      {shown.map((m) => (
        <Face
          key={m.id}
          member={faceOf(m)}
          name={m.display_name}
          size={shown.length === 1 ? 'md' : 'sm'}
        />
      ))}
    </span>
  );
}
