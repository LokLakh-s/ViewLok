# The interface's fonts

The fonts a member can choose: Atkinson Hyperlegible, Nunito, Lexend, Literata. All under the SIL Open Font License 1.1
(`OFL-*.txt`, to keep with the files).

From `google/fonts` (`ofl/`). Atkinson Hyperlegible as it is; Nunito, Lexend and Literata brought from their variable version
to two fixed ones (regular 400, bold 700; Literata at the optical size 12) with fontTools (`varLib.instancer`), nothing
else changed: Android would show a variable font in its default weight.
