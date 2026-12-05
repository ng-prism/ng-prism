// picomatch publishes no types of its own: what the app scan's worker calls of it.
declare module 'picomatch' {
    /** A function that tells whether a path (with forward slashes) matches one of `glob`. */
    function picomatch(glob: string | string[], options?: { dot?: boolean }): (path: string) => boolean;

    export default picomatch;
}
