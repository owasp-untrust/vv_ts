import { z } from "zod";
import { ALLOWDUPS, UNIQUE, vv, type VVInfer } from "@untrust/vv/zod";
import { PUBLIC, type PublicDisclosure } from "@untrust/vv/zod";
import { CodingIdentifier } from "@untrust/vv/prebuilt";
import { PrintableAscii } from "@untrust/vv/prebuilt";
import { vv_ClassMember } from "../packages/vv/test/fixtures/ClassDiagramSchemas.js";

class MemberName extends PrintableAscii<PublicDisclosure> {
  constructor(value: string) { super(value, PUBLIC); }
  protected min() { return 0; }
  protected max() { return 1000; }
}

const vv_CodingIdentifier = vv.val(CodingIdentifier);
const vv_MemberNameOrEmpty = vv.union([MemberName, vv.enum([""])]);
const memberNameOrEmptyOutput: MemberName | "" = vv_MemberNameOrEmpty.parse("MemberName");
void memberNameOrEmptyOutput;

type Identifier = VVInfer<typeof vv_CodingIdentifier>;
const identifier: Identifier = vv_CodingIdentifier.parse("Name");
const isIdentifier: CodingIdentifier = identifier;
const Members = vv.array(vv_ClassMember, { min: 0, max: 100 }, UNIQUE, member => member.name);
void Members; void isIdentifier;
const relationKindSchema = vv.enum(['OWNS', 'REF', 'UNK']);
// @ts-expect-error VV schema types do not expose or implement Zod's public schema types.
const zodRelationKindSchema: z.ZodType<'OWNS' | 'REF' | 'UNK'> = relationKindSchema;
void zodRelationKindSchema;
const relaxed = vv.object({ identifier: vv_CodingIdentifier }).optional();
const relaxedValue: VVInfer<typeof relaxed> | undefined = relaxed.parse(undefined);
void relaxedValue;
// @ts-expect-error VV schemas do not expose Zod's constraint-adding API
vv.object({ identifier: vv_CodingIdentifier }).refine(value => value.identifier);
// @ts-expect-error VV schemas hide Zod object configuration methods
vv.object({ identifier: vv_CodingIdentifier }).strict();
// @ts-expect-error raw Zod schemas cannot be composed into VV schemas
vv.object({ identifier: z.string() });
// @ts-expect-error raw Zod schemas cannot be converted into VV schemas
vv.val(z.string());
// @ts-expect-error raw Zod schemas cannot be converted into VV number schemas
vv.number(z.number());
// @ts-expect-error raw Zod schemas cannot be used as array items
vv.array(z.string(), { min: 0, max: 5 }, UNIQUE);
// @ts-expect-error raw Zod schemas cannot be used as map values
vv.recordMap(CodingIdentifier, z.string(), { min: 0, max: 5 });
// @ts-expect-error ALLOWDUPS cannot receive an extractor
vv.array(vv_CodingIdentifier, { min: 0, max: 1 }, ALLOWDUPS, value => value);
// @ts-expect-error the extractor is contextually typed as ClassMember
vv.array(vv_ClassMember, { min: 0, max: 1 }, UNIQUE, member => member.doesNotExist);
