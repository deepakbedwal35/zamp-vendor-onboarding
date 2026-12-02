# rules/src

Pure invoice-processing rules: no I/O, no AI, no clock except where one is passed in.
Every decision the system makes is made here.

**Every threshold lives in `policy.js`.** Nothing else hard-codes one.
