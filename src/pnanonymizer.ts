import { dataSet } from "dcmjs";
import { lists } from "./lists";
import Randomizer from "./randomizer";

interface PersonName {
  Alphabetic?: string;
  Ideographic?: string;
  Phonetic?: string;
}

class PNAnonymizer {
  private randomizer: Randomizer;
  lists: lists;

  constructor(randomizer: Randomizer) {
    this.randomizer = randomizer;
    this.lists = new lists();
  }

  anonymize = async (dataset: dataSet, dataTag: string): Promise<boolean> => {
    if (dataset[dataTag].vr != "PN") {
      return false;
    }

    let patientSex = "";
    if ("00100040" in dataset) {
      patientSex = dataset["00100040"].Value[0]; //PatientSex
    }

    if (dataset[dataTag].Value.length > 0) {
      for (const name of dataset[dataTag].Value) {
        await this.replaceName(name, patientSex);
      }
    } else {
      dataset[dataTag].Value = [{ Alphabetic: await this.newPN("", patientSex) }];
    }

    return true;
  };

  // A name can also be stored in ideographic and phonetic characters. Those components
  // identify the patient as well, so only a new alphabetic component is kept.
  private async replaceName(name: PersonName, patientSex: string) {
    const originalName = name.Alphabetic || name.Ideographic || name.Phonetic || "";

    name.Alphabetic = await this.newPN(originalName, patientSex);
    delete name.Ideographic;
    delete name.Phonetic;
  }

  async newPN(originalValue: string, sex = "") {
    let firstNames: string[];
    if (sex == "F") {
      firstNames = this.lists.femaleFirstNames;
    } else if (sex == "M") {
      firstNames = this.lists.maleFirstNames;
    } else {
      firstNames = this.lists.allFirstNames;
    }
    const lastNames = this.lists.lastNames;
    if (originalValue != undefined) {
      originalValue = originalValue.replaceAll("^", "");
    }

    const indices = await this.randomizer.getIntsFromRanges(
      originalValue,
      this.lists.lastNames.length,
      firstNames.length,
      this.lists.allFirstNames.length,
    );

    return `${lastNames[indices[0]]}^${firstNames[indices[1]]}^${
      this.lists.allFirstNames[indices[2]]
    }`;
  }
}

export default PNAnonymizer;
