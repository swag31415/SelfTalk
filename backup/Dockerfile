FROM alpine:3.22
RUN apk add --no-cache sqlite tzdata
COPY backup.sh /backup.sh
RUN chmod 755 /backup.sh \
  && echo '40 3 * * * /backup.sh > /proc/1/fd/1 2>&1' > /etc/crontabs/root
ENV TZ=America/New_York
CMD ["crond", "-f", "-l", "8"]
