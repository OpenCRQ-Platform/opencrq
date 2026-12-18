-- A rule conditioned on a defence family matches no test since a test names its control: nothing
-- reads the condition any more, so the rule would match every definition its other conditions name.
DELETE FROM "measurement_rules" WHERE "tests_family" IS NOT NULL;
