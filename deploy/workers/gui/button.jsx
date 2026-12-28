import { Button as Original } from "@/components/ui/button";
export function Button(props) {
  return (
    <Original
      {...props}
      disabled={
        props.disabled ||
        (props.type === "submit" && document.body.dataset.mode !== "live")
      }
    />
  );
}
