export default function Loading() {
  return (
    <div className="space-y-6">
      <div className="h-10 w-56 animate-pulse rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-40 animate-pulse rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow"
          />
        ))}
      </div>
    </div>
  );
}
