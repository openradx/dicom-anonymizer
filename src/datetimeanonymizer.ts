import { data, dataSet } from "dcmjs";
import { isPrivateTag } from "./utils";

type returnarg = {
  value: string;
  tag: string;
};

class DateTimeAnonymizer {
  private offset: number;

  constructor(dateOffsetHours: number) {
    this.offset = dateOffsetHours * 60 * 60 * 1000;
  }

  anonymize = async (dataset: dataSet, dataTag: string): Promise<boolean> => {
    // Skip private tags as they are not in the standard dictionary
    if (isPrivateTag(dataTag)) {
      return false;
    }

    if (dataset[dataTag].vr != "DA" && dataset[dataTag].vr != "DT") {
      return false;
    }
    if (dataset[dataTag].Value[0] == undefined) {
      return true;
    }

    if (dataset[dataTag].vr == "DA") {
      await this.anonymizeDateAndTime(dataset, dataTag);
    } else {
      await this.anonymizeDatetime(dataset, dataTag);
    }

    return true;
  };

  async anonymizeDateAndTime(dataset: dataSet, dataTag: string) {
    const dates = dataset[dataTag].Value;
    const result: returnarg = this.checkTag(dataset, dataTag);

    const times: string = result.value;

    const newDates: string[] = [];
    const newTimes: string[] = [];

    for (const [date, time] of this.zipLongest("", dates, times)) {
      if (!date) {
        newDates.push(date);
        newTimes.push(time);
        continue;
      }

      // The predecessor of DICOM used the formats YYYY.MM.DD and HH:MM:SS.frac
      const newDateTime = this.shiftDateTime(date.replaceAll(".", "") + time.replaceAll(":", ""));

      newDates.push(newDateTime.slice(0, 8));
      newTimes.push(newDateTime.slice(8));
    }

    dataset[dataTag].Value = newDates;
    if (times.length > 0) {
      try {
        dataset[result.tag].Value = newTimes;
        delete dataset[result.tag]._rawValue;
      } catch {
        console.log("Time tag does not exist: " + result.tag);
      }
    }
  }

  async anonymizeDatetime(dataset: dataSet, dataTag: string) {
    const dateTimes = dataset[dataTag].Value;
    const newDateTimes: string[] = [];

    for (const dateTimeValue of dateTimes) {
      // In a file, values with an odd length end with a space, which would hide the UTC offset
      const newDateTimeString = dateTimeValue && this.shiftDateTime(dateTimeValue.trim());
      newDateTimes.push(newDateTimeString);
    }
    dataset[dataTag].Value = newDateTimes;
  }

  // Only the date and the hour change, everything after them is kept as it is
  shiftDateTime = (dateTimeValue: string): string => {
    const utcOffset = dateTimeValue.match(/[+-]\d{4}$/)?.[0] ?? "";
    const dateTime = dateTimeValue.slice(0, dateTimeValue.length - utcOffset.length);

    const oldDateTime = this.parseDateHour(dateTime);
    const newDateTime = new Date(oldDateTime.getTime() + this.offset);
    const newDateHour = this.formatDateHour(newDateTime).slice(0, dateTime.length);

    return newDateHour + dateTime.slice(newDateHour.length) + utcOffset;
  };

  // The dates are handled as UTC, so that daylight saving time does not change the shift
  parseDateHour = (dateTime: string): Date => {
    const year = Number(dateTime.slice(0, 4));
    const month = Number(dateTime.slice(4, 6) || 1);
    const day = Number(dateTime.slice(6, 8) || 1);
    const hour = Number(dateTime.slice(8, 10));

    return new Date(Date.UTC(year, month - 1, day, hour));
  };

  formatDateHour = (date: Date): string => {
    const padZero = (value: number, length: number) => String(value).padStart(length, "0");

    return (
      padZero(date.getUTCFullYear(), 4) +
      padZero(date.getUTCMonth() + 1, 2) +
      padZero(date.getUTCDate(), 2) +
      padZero(date.getUTCHours(), 2)
    );
  };

  zipLongest = (fillValue = "", ...arr: string[]): string[][] => {
    const maxLength = Math.max(...arr.map((arr: string) => arr.length));

    return Array.from({ length: maxLength }, (_, index) => {
      return arr.map((arr: string[number]) => (arr[index] !== undefined ? arr[index] : fillValue));
    });
  };

  checkTag = (dataset: dataSet, dataTag: string): returnarg => {
    const tagName =
      data.DicomMetaDictionary.dictionary[data.DicomMetaDictionary.punctuateTag(dataTag)].name;
    const timeName = tagName.replace("Date", "Time");

    if (typeof data.DicomMetaDictionary.nameMap[timeName] !== "undefined") {
      let timeNameTag = data.DicomMetaDictionary.nameMap[timeName].tag;
      timeNameTag = data.DicomMetaDictionary.unpunctuateTag(timeNameTag);

      if (timeNameTag in dataset) {
        const timeElement = dataset[timeNameTag];
        const returnArg: returnarg = {
          value: timeElement.Value,
          tag: timeNameTag,
        };

        return returnArg;
      } else {
        const returnArg: returnarg = {
          value: "",
          tag: "",
        };
        return returnArg;
      }
    } else {
      const returnArg: returnarg = {
        value: "",
        tag: "",
      };
      return returnArg;
    }
  };
}

export default DateTimeAnonymizer;
