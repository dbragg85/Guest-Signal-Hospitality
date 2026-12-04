import type { ReactNode } from "react";

type GuestSignalIntroProps = {
  kicker: string;
  title: string;
  description: string;
  actions: ReactNode;
  note?: ReactNode;
};

export function GuestSignalIntro({ kicker, title, description, actions, note }: GuestSignalIntroProps) {
  return (
    <div>
      <p className="text-sm font-semibold text-amber-800">{kicker}</p>
      <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-[-0.035em] text-slate-950 sm:text-5xl lg:text-6xl">{title}</h1>
      <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">{description}</p>
      <div className="mt-7 flex flex-col items-start gap-3 sm:flex-row sm:items-center">{actions}</div>
      {note ? <p className="mt-4 text-sm text-slate-600">{note}</p> : null}
    </div>
  );
}
