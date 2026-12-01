/**
 * Анатомическая карта для «Рентгена»: полигоны мышц спереди и сзади.
 *
 * Источник: react-body-highlighter 2.0.5 (https://github.com/giavinh79/react-body-highlighter), лицензия MIT.
 * Copyright (c) 2020 GV79. Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the "Software"), to deal in the Software without restriction, including without
 * limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software,
 * and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright
 * notice and this permission notice shall be included in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
 *
 * Изменения: оба вида приведены к общему viewBox 0 0 100 200 (одна высота, центр по x = 50),
 * части сопоставлены с нашими группами (`MuscleGroup`). Голова, шея, колени и предплечья — нейтральное тело (group: null).
 * Сгенерировано скриптом, руками координаты не правились.
 */
import type { MuscleGroup } from "./xray.ts";

export type BodySide = "front" | "back";
export type BodyShape = { part: string; group: MuscleGroup | null; points: string };

export const BODY_VIEWBOX = "0 0 100 200";

export const BODY_MAP: Readonly<Record<BodySide, readonly BodyShape[]>> = {
  front: [
    { part: "chest", group: "chest", points: "51.8,45.5 51.0,58.5 57.7,61.3 67.3,58.9 70.0,51.0 61.7,45.5" },
    { part: "chest", group: "chest", points: "30.4,50.2 32.0,58.9 41.1,61.3 48.2,58.5 47.8,45.9 37.9,45.9" },
    { part: "obliques", group: "abs", points: "68.0,66.5 66.9,60.5 58.5,62.9 59.7,67.3 60.1,85.9 65.3,81.6 66.1,72.8" },
    { part: "obliques", group: "abs", points: "34.3,81.2 33.5,74.8 31.6,66.5 32.7,60.5 41.1,62.5 39.5,66.5 39.5,86.3" },
    { part: "abs", group: "abs", points: "56.1,62.5 57.7,67.3 58.1,80.8 58.1,95.0 56.1,100.6 55.0,106.1 51.4,109.7 51.0,87.1 50.6,70.4 51.0,60.5" },
    { part: "abs", group: "abs", points: "43.9,62.1 48.6,60.5 49.0,70.4 48.6,87.1 48.2,109.3 44.6,105.8 41.1,93.9 41.1,81.2 41.5,67.7" },
    { part: "biceps", group: "biceps", points: "17.7,71.2 18.9,74.4 23.6,69.3 29.6,57.4 28.4,53.0 21.2,59.3" },
    { part: "biceps", group: "biceps", points: "70.8,53.0 69.6,58.2 75.6,69.3 80.7,74.8 81.9,72.0 78.0,58.9" },
    { part: "triceps", group: "triceps", points: "68.8,58.9 68.8,64.9 75.2,75.6 76.8,73.2 74.8,70.4" },
    { part: "triceps", group: "triceps", points: "23.2,72.4 30.4,58.9 30.4,64.1 23.6,76.0" },
    { part: "neck", group: null, points: "55.4,28.0 50.6,37.5 50.6,43.1 61.3,43.9 70.0,48.6 68.8,40.7 62.9,39.1 58.1,34.7" },
    { part: "neck", group: null, points: "29.6,48.6 30.8,41.1 36.7,39.1 41.5,34.4 44.6,28.8 49.0,37.9 48.6,43.1 38.3,43.5" },
    { part: "front-deltoids", group: "shoulders", points: "77.6,56.6 78.8,51.4 78.4,45.1 75.2,41.9 70.4,40.3 71.6,46.6 70.8,51.0" },
    { part: "front-deltoids", group: "shoulders", points: "28.8,51.0 22.0,56.6 20.8,51.4 21.2,44.7 25.2,41.1 29.2,41.1 27.6,47.0" },
    { part: "head", group: null, points: "42.7,7.8 40.3,16.5 42.3,24.0 46.2,27.6 49.8,29.6 54.6,26.8 57.3,23.6 58.9,14.9 56.9,7.4 49.8,5.0" },
    { part: "abductors", group: "quads", points: "52.6,112.1 54.2,126.4 59.7,112.1 61.7,102.2 64.5,96.6 59.7,95.0 56.5,106.5" },
    { part: "abductors", group: "quads", points: "47.8,112.5 45.0,126.8 42.3,117.7 40.7,114.9 39.9,109.3 38.3,104.6 35.1,96.2 39.9,94.6 41.9,101.4 43.9,107.3" },
    { part: "quadriceps", group: "quads", points: "35.1,101.0 37.5,110.1 37.5,129.2 34.7,138.3 31.6,133.9 30.0,121.6 28.8,113.3 30.0,103.0 32.7,97.0" },
    { part: "quadriceps", group: "quads", points: "62.9,107.7 64.1,102.2 66.5,97.0 69.6,103.4 70.4,113.7 67.7,134.3 64.9,138.7 62.1,129.9 61.7,113.3" },
    { part: "quadriceps", group: "quads", points: "39.1,130.7 38.7,114.1 41.5,120.0 44.6,130.7 43.1,136.3 40.3,147.0 36.7,147.4 35.9,141.1" },
    { part: "quadriceps", group: "quads", points: "59.3,146.6 55.4,130.3 60.5,115.7 60.9,131.5 63.7,140.7 62.5,147.4" },
    { part: "quadriceps", group: "quads", points: "33.1,139.5 27.2,146.6 26.4,137.9 26.4,128.8 27.6,116.1 30.0,134.7" },
    { part: "quadriceps", group: "quads", points: "71.2,114.9 73.2,125.6 73.2,141.5 72.0,146.6 66.1,139.5 69.6,134.7" },
    { part: "knees", group: null, points: "34.3,141.1 35.1,144.2 35.9,148.2 36.7,151.8 35.5,157.3 30.4,157.3 28.0,153.4 28.0,148.2 30.8,145.0" },
    { part: "knees", group: null, points: "65.3,141.1 71.6,148.6 71.6,153.0 69.2,157.7 64.5,157.3 62.5,151.8" },
    { part: "calves", group: "calves", points: "70.8,160.9 72.8,154.1 76.0,161.7 78.8,168.0 77.6,187.5 78.8,195.0 74.0,195.0" },
    { part: "calves", group: "calves", points: "25.6,194.2 28.4,165.3 28.8,160.9 26.8,154.9 25.6,158.1 23.2,162.1 21.6,168.0 22.8,187.9 21.6,195.0" },
    { part: "calves", group: "calves", points: "72.0,194.6 69.2,159.7 64.9,158.9 63.7,162.9 63.7,165.6 65.3,177.2" },
    { part: "calves", group: "calves", points: "35.9,158.9 36.3,162.9 36.3,167.2 35.5,172.4 35.5,176.8 32.7,181.9 31.2,187.1 27.6,194.2 28.0,187.5 28.8,180.3 29.2,175.6 29.6,170.0 30.4,164.5 30.8,159.3" },
    { part: "forearm", group: null, points: "7.4,91.1 11.3,78.0 15.7,73.2 17.3,77.2 20.1,76.4 5.8,99.8 1.4,102.2" },
    { part: "forearm", group: null, points: "83.5,72.8 82.3,76.4 79.2,76.0 93.8,100.6 98.6,102.6 92.2,91.9 88.7,79.2" },
    { part: "forearm", group: null, points: "76.8,75.2 76.8,80.4 79.6,86.7 84.3,92.3 91.1,103.4 93.4,101.8" },
    { part: "forearm", group: null, points: "8.2,103.4 14.5,93.1 19.7,86.7 22.4,80.0 22.0,74.8 6.2,101.0" },
  ],
  back: [
    { part: "head", group: null, points: "50.6,5.0 46.5,5.7 42.1,9.8 41.7,16.0 45.8,22.3 55.0,22.3 57.9,16.8 58.3,9.0 55.0,6.1" },
    { part: "trapezius", group: "back", points: "45.4,23.7 48.0,23.7 47.6,38.1 48.0,60.9 39.9,50.9 37.3,40.3 33.6,36.6 40.6,33.7 44.7,28.5" },
    { part: "trapezius", group: "back", points: "52.0,23.7 55.0,23.7 55.7,28.5 59.4,33.3 66.4,36.6 62.7,39.9 60.1,50.9 52.0,60.9 52.8,38.1" },
    { part: "back-deltoids", group: "shoulders", points: "32.2,37.0 26.7,38.8 21.9,43.2 22.6,51.3 27.8,47.6 30.3,45.1" },
    { part: "back-deltoids", group: "shoulders", points: "68.2,37.0 74.4,39.2 78.1,43.6 77.4,51.3 71.5,47.3 69.3,44.0" },
    { part: "upper-back", group: "back", points: "33.6,38.4 31.1,47.3 31.4,52.8 36.2,70.0 47.6,66.4 47.6,62.3 38.4,51.7 35.9,40.6" },
    { part: "upper-back", group: "back", points: "66.4,38.4 68.9,47.6 68.6,53.5 63.8,70.0 52.4,66.4 52.4,62.3 61.6,52.0 64.1,41.0" },
    { part: "triceps", group: "triceps", points: "30.0,48.0 22.3,53.1 19.3,67.5 21.2,75.6 25.6,60.1 30.0,53.1" },
    { part: "triceps", group: "triceps", points: "70.4,48.4 77.7,53.1 81.1,68.2 78.8,75.9 74.1,59.4 70.0,53.1" },
    { part: "triceps", group: "triceps", points: "30.0,55.3 30.0,64.2 26.7,70.0 23.4,71.9 26.3,61.6" },
    { part: "triceps", group: "triceps", points: "69.7,55.3 73.3,60.9 76.3,71.9 73.0,70.0 69.7,64.5" },
    { part: "lower-back", group: "back", points: "48.0,67.8 36.6,71.5 37.3,77.0 49.4,93.2 47.2,76.7" },
    { part: "lower-back", group: "back", points: "52.0,67.8 63.4,71.5 62.7,77.0 50.6,93.2 52.8,77.4" },
    { part: "forearm", group: null, points: "81.4,70.4 85.5,77.0 87.3,86.2 93.2,96.9 89.9,95.0 82.9,82.2 79.6,77.4" },
    { part: "forearm", group: null, points: "18.6,70.4 14.5,77.4 12.7,85.9 6.8,96.9 10.1,95.0 17.5,81.4 20.4,76.7" },
    { part: "forearm", group: null, points: "77.0,73.7 73.7,72.3 75.2,78.1 85.5,94.7 87.3,99.1 88.4,95.4" },
    { part: "forearm", group: null, points: "23.0,73.7 25.9,72.3 24.8,77.8 14.9,93.9 12.7,98.7 11.2,95.4" },
    { part: "gluteal", group: "glutes", points: "45.4,91.0 32.9,98.7 32.5,107.5 34.0,113.8 47.6,109.7 49.4,104.2" },
    { part: "gluteal", group: "glutes", points: "54.6,90.6 50.9,103.9 52.0,109.4 65.6,113.8 67.1,107.9 66.7,98.7" },
    { part: "adductor", group: "hamstrings", points: "48.3,111.2 45.4,111.2 42.5,113.4 45.8,129.6 48.7,122.2 49.1,116.7" },
    { part: "adductor", group: "hamstrings", points: "51.7,110.8 55.0,111.6 57.9,113.8 54.2,129.6 51.7,122.6 50.9,116.7" },
    { part: "hamstring", group: "hamstrings", points: "31.8,110.5 33.6,116.7 38.4,113.8 37.3,121.9 36.6,134.7 32.2,141.7 31.8,131.8 30.7,127.0 30.3,118.6" },
    { part: "hamstring", group: "hamstrings", points: "68.6,110.1 66.7,116.4 61.9,113.8 63.4,123.0 64.1,134.7 68.2,141.7 68.6,132.5 69.7,127.7 70.4,118.9" },
    { part: "hamstring", group: "hamstrings", points: "40.3,113.4 45.0,131.1 41.7,149.1 38.1,136.9 38.8,121.9" },
    { part: "hamstring", group: "hamstrings", points: "60.1,113.4 61.6,122.6 62.3,137.3 58.6,149.1 55.3,131.4" },
    { part: "knees", group: null, points: "36.6,137.3 33.6,142.4 35.9,148.7 39.2,145.4" },
    { part: "knees", group: null, points: "64.1,137.7 61.2,145.8 64.5,148.7 66.7,142.4" },
    { part: "calves", group: "calves", points: "32.2,143.5 31.4,149.4 28.1,160.1 27.4,171.5 28.9,175.2 31.4,171.8 32.5,160.5 34.4,152.7 34.4,149.1" },
    { part: "calves", group: "calves", points: "39.2,147.6 37.3,149.8 35.5,153.5 33.6,160.8 32.9,170.7 36.2,177.7 40.3,169.6 40.6,150.9" },
    { part: "calves", group: "calves", points: "61.2,147.6 59.7,150.5 60.1,169.6 64.1,177.4 67.8,170.7 66.4,160.1 64.5,152.0" },
    { part: "calves", group: "calves", points: "67.8,143.5 69.3,150.5 72.2,159.7 73.0,171.5 71.1,174.8 69.3,172.2 67.8,160.1 65.6,150.2" },
    { part: "left-soleus", group: "calves", points: "31.4,174.1 32.9,174.1 35.9,179.2 33.3,195.0 31.4,189.5 30.0,176.3" },
    { part: "right-soleus", group: "calves", points: "67.1,174.1 68.9,174.1 70.4,176.3 68.9,189.1 67.5,194.6 64.9,179.6" },
  ],
};

/** Группы, которые видны на этой стороне силуэта. */
export function groupsOnSide(side: BodySide): Set<MuscleGroup> {
  return new Set(BODY_MAP[side].flatMap((shape) => (shape.group ? [shape.group] : [])));
}
