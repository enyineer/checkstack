import { Card, CardContent, Disclosure, FactList } from "@checkstack/ui";

/** Tuning help for whoever looks into slow jobs. Closed until asked for. */
export const QueueTipsCard = () => (
  <Card>
    <CardContent className="pt-[var(--d-pad)]">
      <Disclosure label="Advanced" summary="Tips when jobs run late">
        <FactList
          className="mt-4"
          layout="stacked"
          facts={[
            {
              label: "Many jobs wait and the server has time left",
              value:
                'Raise "Jobs at the same time". 10 is a careful start, 25 to 50 suits many checks.',
            },
            {
              label: "The processor is busy most of the time",
              value: "Add another server. More jobs at the same time would make it slower.",
            },
            {
              label: "The database reports too many connections",
              value: 'Lower "Jobs at the same time", or let the database accept more connections.',
            },
            {
              label: "A checked service answers with too many requests",
              value: 'Lower "Jobs at the same time", or run those checks less often.',
            },
          ]}
        />
      </Disclosure>
    </CardContent>
  </Card>
);
