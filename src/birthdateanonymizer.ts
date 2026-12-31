import { dataSet } from "dcmjs";
import DateTimeAnonymizer from "./datetimeanonymizer";
import Randomizer from "./randomizer";
import { getDateOffsetHours } from "./utils";

const PATIENT_BIRTH_DATE = "00100030";

/**
 * Shifts the birth date (and the birth time) independently of all other dates.
 *
 * If some dates keep their original value, the common offset can be calculated from a shifted date
 * of the same day, and with it the original birth date. The offset of the birth date is therefore
 * derived from the birth date itself, so that it is the same in all studies of a patient.
 */
class BirthDateAnonymizer {
  private randomizer: Randomizer;

  constructor(randomizer: Randomizer) {
    this.randomizer = randomizer;
  }

  anonymize = async (dataset: dataSet, dataTag: string): Promise<boolean> => {
    if (dataTag != PATIENT_BIRTH_DATE) {
      return false;
    }

    // The same date can be written as YYYYMMDD or YYYY.MM.DD
    const birthDate = dataset[dataTag].Value.join().replace(/\D/g, "");
    const offsetHours = await getDateOffsetHours(this.randomizer, `birthDateOffset${birthDate}`);
    return new DateTimeAnonymizer(offsetHours).anonymize(dataset, dataTag);
  };
}

export default BirthDateAnonymizer;
