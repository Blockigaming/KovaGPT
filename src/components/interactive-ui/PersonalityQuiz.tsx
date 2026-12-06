import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PersonalityBlock } from "@/lib/interactive-ui.mjs";

export function PersonalityQuiz({ block }: { block: PersonalityBlock }) {
  const headingId = useId();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const question = block.questions[index];
  const totals = new Map(block.profiles.map(({ id }) => [id, 0]));
  answers.forEach((option, index) => {
    const profile = block.questions[index].options[option].profile;
    totals.set(profile, (totals.get(profile) ?? 0) + 1);
  });
  const best = Math.max(...totals.values());
  return (
    <section
      aria-labelledby={headingId}
      className="my-4 grid min-w-0 gap-3 [overflow-wrap:anywhere]"
    >
      <h3 id={headingId} className="font-semibold">
        {block.title}
      </h3>
      {question ? (
        <>
          <progress
            value={index + 1}
            max={block.questions.length}
            aria-label="Question progress"
            className="w-full accent-current"
          />
          <p className="text-sm text-muted-foreground">
            Question {index + 1} of {block.questions.length}
          </p>
          <fieldset className="grid gap-1">
            <legend className="font-medium">{question.prompt}</legend>
            {question.options.map((option, position) => (
              <label
                key={position}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-accent"
              >
                <input
                  type="radio"
                  name={headingId}
                  checked={answers[index] === position}
                  className="shrink-0 accent-current"
                  onChange={() =>
                    setAnswers((previous) => Object.assign([...previous], { [index]: position }))
                  }
                />
                {option.label}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            {index > 0 && (
              <Button type="button" variant="ghost" onClick={() => setIndex(index - 1)}>
                Previous question
              </Button>
            )}
            <Button
              type="button"
              disabled={answers[index] === undefined}
              onClick={() => setIndex(index + 1)}
            >
              {index + 1 < block.questions.length ? "Next question" : "See results"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p role="status" className="font-medium">
            Your results
          </p>
          {block.profiles
            .filter(({ id }) => totals.get(id) === best)
            .map((profile) => (
              <div key={profile.id}>
                <h4 className="font-semibold">{profile.title}</h4>
                <p className="text-sm">{profile.description}</p>
              </div>
            ))}
          <Button
            type="button"
            variant="ghost"
            className="justify-self-start"
            onClick={() => {
              setAnswers([]);
              setIndex(0);
            }}
          >
            Restart
          </Button>
        </>
      )}
    </section>
  );
}
