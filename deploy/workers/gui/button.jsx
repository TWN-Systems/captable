export function Button({ variant, className = "", ...props }) {
	const locked =
		props.type === "submit" && document.body.dataset.mode !== "live";
	return (
		<button
			{...props}
			disabled={props.disabled || locked}
			className={
				"rounded-md border text-sm px-4 py-2 font-medium disabled:opacity-50 " +
				(variant ? "bg-white" : "bg-slate-900 text-white") +
				" " +
				className
			}
		/>
	);
}
