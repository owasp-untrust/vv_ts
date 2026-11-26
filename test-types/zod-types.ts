import { z } from "zod";
import { ALLOWDUPS, CodingIdentifier, UNIQUE, vv, vv_CodingIdentifier, vv_ClassMember } from "@untrust/vv/zod";

type Identifier = z.output<typeof vv_CodingIdentifier>;
const identifier: Identifier = vv_CodingIdentifier.parse("Name");
const isIdentifier: CodingIdentifier = identifier;
const Members = vv.array(vv_ClassMember, { min: 0, max: 100 }, UNIQUE, member => member.name);
void Members; void isIdentifier;
// @ts-expect-error ALLOWDUPS cannot receive an extractor
vv.array(vv_CodingIdentifier, { min: 0, max: 1 }, ALLOWDUPS, value => value);
// @ts-expect-error the extractor is contextually typed as ClassMember
vv.array(vv_ClassMember, { min: 0, max: 1 }, UNIQUE, member => member.doesNotExist);
