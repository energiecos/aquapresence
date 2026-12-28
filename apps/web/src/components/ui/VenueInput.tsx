import { useId, type ComponentProps } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { getMeta } from "../../db/dexie";
import { Input } from "./Input";

export function VenueInput(props: ComponentProps<typeof Input>) {
  const id = useId();
  const list = useLiveQuery(() => getMeta("venues"));
  return (
    <>
      <Input {...props} list={id} />
      <datalist id={id}>
        {list?.map((v) => (
          <option key={v.id} value={v.name} />
        ))}
      </datalist>
    </>
  );
}
